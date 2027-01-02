import { parseClassCodeList } from '../config.js';
import { retryTelegramGetUpdates, telegramCall } from './telegram-otp.js';

const MAX_TELEGRAM_TEXT_LENGTH = 3_900;
const WORKFLOW_FILE = 'erp-daily-sync.yml';

function truncateText(value, maxLength = 180) {
  const text = String(value ?? '').replace(/\s+/gu, ' ').trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3)}...`;
}

export function parseTelegramFallbackReply(text) {
  const value = String(text ?? '').trim();
  if (/^\/(?:skip|cancel)(?:@\w+)?$/iu.test(value)) return { action: 'skip' };
  const retryMatch = value.match(/^\/retry(?:@\w+)?(?:\s+(.+))?$/iu);
  if (!retryMatch) return null;
  const classCodes = parseClassCodeList(retryMatch[1] ?? '');
  return classCodes.length ? { action: 'retry', classCodes } : { action: 'retry' };
}

export function buildWorkflowUrls({ githubServerUrl = 'https://github.com', githubRepository = '', githubRunId = '' } = {}) {
  const repo = String(githubRepository ?? '').trim();
  if (!/^[^/\s]+\/[^/\s]+$/u.test(repo)) return { workflowUrl: '', runUrl: '' };
  const base = String(githubServerUrl || 'https://github.com').replace(/\/+$/u, '');
  const workflowUrl = `${base}/${repo}/actions/workflows/${WORKFLOW_FILE}`;
  const runId = String(githubRunId ?? '').trim();
  const runUrl = /^\d+$/u.test(runId) ? `${base}/${repo}/actions/runs/${runId}` : '';
  return { workflowUrl, runUrl };
}

export function buildWorkflowReplyMarkup({ workflowUrl = '', runUrl = '' } = {}) {
  const row = [];
  if (workflowUrl) row.push({ text: 'Chạy lại Workflow', url: workflowUrl });
  if (runUrl) row.push({ text: 'Xem Log', url: runUrl });
  return row.length ? { inline_keyboard: [row] } : undefined;
}

export function formatTelegramFailureMessage({
  summary = null,
  fatalError = '',
  dryRun = true,
  waitSeconds = 0,
  workflowUrl = '',
  title = 'ERP Auto Link gặp lỗi',
} = {}) {
  const lines = [
    `${title} (${dryRun ? 'DRY_RUN' : 'LIVE'})`,
  ];

  if (summary) {
    lines.push(
      `Kết quả: khớp ${summary.matched ?? 0} | ghi ${dryRun ? 0 : (summary.written ?? 0)} (dryRun ${summary.dryRun ?? 0}) | lỗi ${summary.failed ?? 0} | không thấy ${summary.notFound ?? 0} | lệch giờ ${summary.timeMismatch ?? 0} | trùng ${summary.ambiguous ?? 0}`,
    );
  }

  if (fatalError) {
    lines.push('', `Lỗi chính: ${truncateText(fatalError, 320)}`);
  }

  const failedItems = summary?.failedItems ?? [];
  if (failedItems.length) {
    lines.push('', 'Các lớp bị lỗi:');
    for (const item of failedItems.slice(0, 15)) {
      lines.push(`- Dòng ${item.rowNumber} | ${item.classCode}: ${truncateText(item.error, 140)}`);
    }
    if (failedItems.length > 15) lines.push(`- ... và ${failedItems.length - 15} lớp khác`);
  }

  const notFoundItems = summary?.notFoundItems ?? [];
  if (notFoundItems.length) {
    const codes = notFoundItems.slice(0, 10).map((item) => item.classCode).join(', ');
    lines.push('', `Không tìm thấy (${notFoundItems.length}): ${codes}${notFoundItems.length > 10 ? ', ...' : ''}`);
  }

  const retryCodes = [
    ...failedItems.map((item) => item.classCode),
  ];
  const uniqueRetryCodes = [...new Set(retryCodes.filter(Boolean))];

  if (waitSeconds > 0 && uniqueRetryCodes.length) {
    lines.push(
      '',
      `Trả lời trong ${waitSeconds}s để chạy lại ngay trong phiên này:`,
      '- /retry (chạy lại các lớp bị lỗi)',
      '- /retry MA_LOP_1,MA_LOP_2 (chỉ định mã lớp cụ thể)',
      '- /skip (bỏ qua và kết thúc job)',
    );
  }

  if (workflowUrl) {
    lines.push('', 'Chạy lại thủ công sau khi kiểm tra:');
    if (uniqueRetryCodes.length) {
      lines.push(`Nhấn "Chạy lại Workflow", nhập retry_classes: ${uniqueRetryCodes.join(',')}`);
    } else {
      lines.push('Nhấn nút "Chạy lại Workflow" bên dưới để kích hoạt lại GitHub Actions.');
    }
  }

  const text = lines.join('\n');
  return text.length <= MAX_TELEGRAM_TEXT_LENGTH ? text : `${text.slice(0, MAX_TELEGRAM_TEXT_LENGTH - 3)}...`;
}

export function formatTelegramCompletionMessage({
  summary,
  dryRun = true,
} = {}) {
  const lines = [
    `ERP Auto Link hoàn tất (${dryRun ? 'DRY_RUN' : 'LIVE'})`,
    `Kết quả: khớp ${summary?.matched ?? 0} | ghi ${dryRun ? 0 : (summary?.written ?? 0)} (dryRun ${summary?.dryRun ?? 0}) | lỗi ${summary?.failed ?? 0} | không thấy ${summary?.notFound ?? 0} | lệch giờ ${summary?.timeMismatch ?? 0} | trùng ${summary?.ambiguous ?? 0} | hết buổi ${summary?.noAvailableLinks ?? 0}`,
  ];

  const notFoundItems = summary?.notFoundItems ?? [];
  if (notFoundItems.length) {
    const list = notFoundItems.slice(0, 15).map((item) => `- Dòng ${item.rowNumber} | ${item.classCode}`).join('\n');
    lines.push('', `Các mã không tìm thấy (${notFoundItems.length}):`, list);
    if (notFoundItems.length > 15) lines.push(`- ... và ${notFoundItems.length - 15} mã khác`);
  }

  const text = lines.join('\n');
  return text.length <= MAX_TELEGRAM_TEXT_LENGTH ? text : `${text.slice(0, MAX_TELEGRAM_TEXT_LENGTH - 3)}...`;
}

export async function sendTelegramAlert({
  botToken,
  chatId,
  text,
  replyMarkup,
  callTelegram = telegramCall,
}) {
  if (!botToken || !chatId) return { sent: false, reason: 'unconfigured' };
  const payload = { chat_id: chatId, text, disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await callTelegram(botToken, 'sendMessage', payload);
  return { sent: true };
}

export async function notifyAndWaitForTelegramRetry({
  botToken,
  chatId,
  waitSeconds = 120,
  summary,
  dryRun = true,
  githubServerUrl = 'https://github.com',
  githubRepository = '',
  githubRunId = '',
  callTelegram = telegramCall,
}) {
  if (!botToken || !chatId) return { action: 'skip', reason: 'unconfigured' };
  const boundedWait = Math.min(Math.max(Number(waitSeconds) || 0, 0), 300);
  const { workflowUrl, runUrl } = buildWorkflowUrls({ githubServerUrl, githubRepository, githubRunId });
  const replyMarkup = buildWorkflowReplyMarkup({ workflowUrl, runUrl });

  let offset = 0;
  if (boundedWait > 0) {
    const pending = await retryTelegramGetUpdates(() => callTelegram(botToken, 'getUpdates', { timeout: 0 }));
    offset = pending.reduce((next, update) => Math.max(next, update.update_id + 1), 0);
  }

  const text = formatTelegramFailureMessage({
    summary,
    dryRun,
    waitSeconds: boundedWait,
    workflowUrl,
  });
  await sendTelegramAlert({ botToken, chatId, text, replyMarkup, callTelegram });

  if (boundedWait === 0) return { action: 'skip', reason: 'disabled' };

  const deadline = Date.now() + boundedWait * 1000;
  const getUpdates = (body, timeoutMs) => retryTelegramGetUpdates(
    () => callTelegram(botToken, 'getUpdates', body, timeoutMs),
    { deadline },
  );

  while (Date.now() < deadline) {
    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    const updates = await getUpdates({
      offset,
      timeout: Math.min(20, remaining),
      allowed_updates: ['message'],
    }, Math.min(25_000, remaining * 1000 + 2_000));

    for (const update of updates) {
      offset = Math.max(offset, update.update_id + 1);
      const message = update.message;
      if (String(message?.chat?.id) !== String(chatId)
        || String(message?.from?.id) !== String(chatId)
        || message?.chat?.type !== 'private') continue;

      const reply = parseTelegramFallbackReply(message.text);
      if (!reply) continue;

      if (reply.action === 'retry') {
        await sendTelegramAlert({
          botToken,
          chatId,
          text: reply.classCodes?.length
            ? `Đã nhận lệnh /retry. Đang chạy lại: ${reply.classCodes.join(', ')}.`
            : 'Đã nhận lệnh /retry. Đang chạy lại các lớp bị lỗi trong phiên hiện tại.',
          callTelegram,
        });
        return reply;
      }

      await sendTelegramAlert({
        botToken,
        chatId,
        text: 'Đã nhận lệnh /skip. Kết thúc lần chạy và giữ nguyên các ô lỗi.',
        callTelegram,
      });
      return { action: 'skip', reason: 'user' };
    }
  }

  await sendTelegramAlert({
    botToken,
    chatId,
    text: 'Hết thời gian chờ lệnh /retry qua Telegram. Job sẽ kết thúc; bạn có thể nhấn "Chạy lại Workflow" ở tin nhắn trên khi sẵn sàng.',
    replyMarkup,
    callTelegram,
  });
  return { action: 'skip', reason: 'timeout' };
}
