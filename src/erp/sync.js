import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, validateConfig } from '../config.js';
import { readClassRows } from '../sheets/reader.js';
import { launchErpBrowser, saveErpBrowserSession } from './browser.js';
import { openAuthenticatedTarget } from './session.js';
import { formatSummaryForLog, runSyncPass, summarizeOutcomes } from '../services/sync.js';
import {
  buildWorkflowReplyMarkup,
  buildWorkflowUrls,
  formatTelegramCompletionMessage,
  formatTelegramFailureMessage,
  notifyAndWaitForTelegramRetry,
  sendTelegramAlert,
} from './telegram-fallback.js';
import { createLogger } from '../utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
let browser;
let page;
let context;
let sessionStatePath;
let sessionRestored;

async function captureFailureScreenshot(targetPage, log) {
  if (!targetPage) return false;
  try {
    const bodyText = await targetPage.locator('body').innerText();
    const hasProfileDetails = /thông tin cá nhân|thông tin tài khoản|mã đăng ký telegram/iu.test(bodyText);
    if (hasProfileDetails) {
      log.info('Skipped failure screenshot because the current page contains ERP profile details.');
      return false;
    }
    const artifactDirectory = resolve('artifacts');
    await mkdir(artifactDirectory, { recursive: true });
    await targetPage.screenshot({
      path: resolve(artifactDirectory, 'erp-daily-sync-failure.png'),
      animations: 'disabled',
      mask: [targetPage.locator('input'), targetPage.getByRole('row')],
    });
    return true;
  } catch (screenshotError) {
    log.warn('Could not capture the masked ERP failure screenshot.', { error: screenshotError.message });
    return false;
  }
}

async function notifyFatalFailure(errorMessage) {
  if (!config.telegramBotToken || !config.telegramChatId) return;
  try {
    const { workflowUrl, runUrl } = buildWorkflowUrls(config);
    const text = formatTelegramFailureMessage({
      fatalError: errorMessage,
      dryRun: config.dryRun,
      workflowUrl,
    });
    await sendTelegramAlert({
      botToken: config.telegramBotToken,
      chatId: config.telegramChatId,
      text,
      replyMarkup: buildWorkflowReplyMarkup({ workflowUrl, runUrl }),
    });
  } catch (telegramError) {
    logger.warn('Could not send fatal failure alert to Telegram.', { error: telegramError.message });
  }
}

try {
  validateConfig(config, { requireErp: true, requireSheets: true });
  const records = await readClassRows({
    spreadsheetId: config.spreadsheetId,
    sheetGid: config.sheetGid,
    serviceAccountJson: config.googleServiceAccount,
  });
  logger.info('Sheet class rows loaded.', {
    classCount: records.length,
    ...(config.retryClasses.length ? { retryFilterCount: config.retryClasses.length } : {}),
  });

  ({ browser, context, page, sessionStatePath, sessionRestored } = await launchErpBrowser());
  logger.info('ERP browser session initialized.', { sessionRestored });
  await openAuthenticatedTarget(page, config);
  await saveErpBrowserSession(context, sessionStatePath);
  const markerPath = resolve('.auth/session-saved-this-run');
  await mkdir(resolve('.auth'), { recursive: true });
  await writeFile(markerPath, 'saved\n', 'utf8');
  logger.info('Authenticated browser session saved for reuse, with a 72-hour maximum age.');

  const { outcomes, summary: initialSummary } = await runSyncPass({
    page,
    records,
    config,
    logger,
    classCodes: config.retryClasses,
  });
  let finalSummary = initialSummary;

  if (finalSummary.failed > 0) {
    await captureFailureScreenshot(page, logger);

    try {
      const decision = await notifyAndWaitForTelegramRetry({
        botToken: config.telegramBotToken,
        chatId: config.telegramChatId,
        waitSeconds: config.retryWaitSeconds,
        summary: finalSummary,
        dryRun: config.dryRun,
        githubServerUrl: config.githubServerUrl,
        githubRepository: config.githubRepository,
        githubRunId: config.githubRunId,
      });

      if (decision.action === 'retry') {
        const retryCodes = decision.classCodes?.length
          ? decision.classCodes
          : finalSummary.failedItems.map((item) => item.classCode);
        const { outcomes: retryOutcomes } = await runSyncPass({
          page,
          records,
          config,
          logger,
          classCodes: retryCodes,
        });
        for (const [rowNumber, outcome] of retryOutcomes.entries()) {
          const previous = outcomes.get(rowNumber);
          const recovered = outcome.status === 'MATCHED' && previous && previous.status !== 'MATCHED';
          outcomes.set(rowNumber, {
            ...outcome,
            retried: true,
            recoveredByRetry: outcome.recoveredByRetry || Boolean(recovered),
          });
        }
        finalSummary = summarizeOutcomes(outcomes);

        const { workflowUrl, runUrl } = buildWorkflowUrls(config);
        if (finalSummary.failed > 0) {
          await captureFailureScreenshot(page, logger);
          const followUp = formatTelegramFailureMessage({
            title: 'Kết quả sau khi /retry',
            summary: finalSummary,
            dryRun: config.dryRun,
            workflowUrl,
          });
          await sendTelegramAlert({
            botToken: config.telegramBotToken,
            chatId: config.telegramChatId,
            text: followUp,
            replyMarkup: buildWorkflowReplyMarkup({ workflowUrl, runUrl }),
          });
        } else {
          await sendTelegramAlert({
            botToken: config.telegramBotToken,
            chatId: config.telegramChatId,
            text: `Đã /retry thành công (${config.dryRun ? 'DRY_RUN' : 'LIVE'}): khớp ${finalSummary.matched} | ghi ${config.dryRun ? 0 : finalSummary.written} | lỗi ${finalSummary.failed} | không thấy ${finalSummary.notFound}.`,
          });
        }
      }
    } catch (telegramError) {
      logger.warn('Telegram failure fallback encountered an error.', { error: telegramError.message });
    }
  } else if (config.telegramBotToken && config.telegramChatId) {
    try {
      const { workflowUrl, runUrl } = buildWorkflowUrls(config);
      await sendTelegramAlert({
        botToken: config.telegramBotToken,
        chatId: config.telegramChatId,
        text: formatTelegramCompletionMessage({ summary: finalSummary, dryRun: config.dryRun }),
        replyMarkup: buildWorkflowReplyMarkup({ workflowUrl, runUrl }),
      });
    } catch (telegramError) {
      logger.warn('Could not send completion summary to Telegram.', { error: telegramError.message });
    }
  }

  logger.info('Daily ERP link synchronization completed.', formatSummaryForLog(finalSummary));
  if (finalSummary.failed) process.exitCode = 1;
} catch (error) {
  logger.error('Daily ERP link synchronization failed.', { error: error.message });
  await captureFailureScreenshot(page, logger);
  await notifyFatalFailure(error.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
