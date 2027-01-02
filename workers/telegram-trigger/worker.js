const WORKFLOW_FILE = 'erp-daily-sync.yml';

export function parseTriggerCommand(text) {
  const value = String(text ?? '').trim();
  if (/^\/(?:start|help)(?:@\w+)?$/iu.test(value)) return { command: 'help' };
  if (/^\/status(?:@\w+)?$/iu.test(value)) return { command: 'status' };
  if (/^\/clear_status(?:@\w+)?$/iu.test(value)) return { command: 'clear_status' };

  const runMatch = value.match(/^\/run(?:@\w+)?(?:\s+(.+))?$/iu);
  if (!runMatch) return null;

  const rawArgs = String(runMatch[1] ?? '').trim();
  if (!rawArgs) return { command: 'run', dryRun: false, retryClasses: [] };

  const tokens = rawArgs.split(/[\s,;]+/u).map((t) => t.trim()).filter(Boolean);
  let dryRun = false;
  const retryClasses = [];

  for (const token of tokens) {
    if (/^(?:dry|dry_run|test)$/iu.test(token)) {
      dryRun = true;
    } else if (!retryClasses.includes(token)) {
      retryClasses.push(token);
    }
  }
  return { command: 'run', dryRun, retryClasses };
}

export function buildDispatchPayload(parsed, ref = 'main') {
  if (parsed.command === 'clear_status') {
    return {
      ref,
      inputs: {
        dry_run: 'false',
        clear_status_only: 'true',
      },
    };
  }
  return {
    ref,
    inputs: {
      dry_run: parsed.dryRun ? 'true' : 'false',
      clear_status_only: 'false',
      ...(parsed.retryClasses?.length ? { retry_classes: parsed.retryClasses.join(',') } : {}),
    },
  };
}

async function sendTelegramReply(fetchImpl, botToken, chatId, text, replyMarkup) {
  const payload = { chat_id: chatId, text, disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Telegram sendMessage failed (HTTP ${response.status}).`);
}

async function triggerGithubWorkflow(fetchImpl, { githubToken, githubRepo, payload }) {
  const url = `https://api.github.com/repos/${githubRepo}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${githubToken}`,
      'User-Agent': 'erp-auto-link-telegram-worker',
      'X-GitHub-Api-Version': '2022-11-28',
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`GitHub dispatch failed (HTTP ${response.status}): ${body.slice(0, 160)}`);
  }
}

async function fetchLatestRuns(fetchImpl, { githubToken, githubRepo }) {
  const url = `https://api.github.com/repos/${githubRepo}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=3`;
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${githubToken}`,
      'User-Agent': 'erp-auto-link-telegram-worker',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!response.ok) throw new Error(`GitHub runs query failed (HTTP ${response.status}).`);
  const data = await response.json();
  return data.workflow_runs ?? [];
}

async function answerCallbackQuery(fetchImpl, botToken, callbackQueryId, text) {
  await fetchImpl(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  }).catch(() => {});
}

export function parseRerunCallbackData(data) {
  const value = String(data ?? '').trim();
  const match = value.match(/^rerun:(LIVE|DRY)(?::(.+))?$/iu);
  if (!match) return null;
  const dryRun = match[1].toUpperCase() === 'DRY';
  const retryClasses = match[2]
    ? match[2].split(/[\s,;]+/u).map((c) => c.trim()).filter(Boolean)
    : [];
  return { command: 'run', dryRun, retryClasses };
}

export async function handleTelegramUpdate(update, env, fetchImpl = fetch) {
  const botToken = env.TELEGRAM_BOT_TOKEN;
  const githubToken = env.GITHUB_TOKEN;
  const githubRepo = env.GITHUB_REPOSITORY;
  const githubRef = env.GITHUB_REF || 'main';
  const chatId = String(env.TELEGRAM_CHAT_ID ?? '').trim();
  const actionsUrl = `https://github.com/${githubRepo}/actions/workflows/${WORKFLOW_FILE}`;

  if (update?.callback_query) {
    const cq = update.callback_query;
    if (!chatId
      || String(cq.from?.id) !== chatId
      || String(cq.message?.chat?.id) !== chatId) {
      return { ignored: true, reason: 'unauthorized_callback' };
    }
    const parsedCallback = parseRerunCallbackData(cq.data);
    if (!parsedCallback) return { ignored: true, reason: 'unknown_callback' };

    const payload = buildDispatchPayload(parsedCallback, githubRef);
    await triggerGithubWorkflow(fetchImpl, { githubToken, githubRepo, payload });
    await answerCallbackQuery(fetchImpl, botToken, cq.id, 'Đã kích hoạt chạy lại workflow!');
    const modeLabel = parsedCallback.dryRun ? 'DRY_RUN' : 'LIVE';
    const scopeLabel = parsedCallback.retryClasses.length ? ` | Lớp: ${parsedCallback.retryClasses.join(', ')}` : '';
    await sendTelegramReply(
      fetchImpl,
      botToken,
      chatId,
      `Đã kích hoạt chạy lại workflow (${modeLabel}${scopeLabel}).`,
      { inline_keyboard: [[{ text: 'Xem tiến trình trên GitHub', url: actionsUrl }]] },
    );
    return { handled: true, command: 'callback_rerun', payload };
  }

  const message = update?.message;
  if (!message) return { ignored: true, reason: 'no_message' };

  if (!chatId
    || String(message.chat?.id) !== chatId
    || String(message.from?.id) !== chatId
    || message.chat?.type !== 'private') {
    return { ignored: true, reason: 'unauthorized_chat' };
  }

  const parsed = parseTriggerCommand(message.text);
  if (!parsed) return { ignored: true, reason: 'unknown_command' };

  if (parsed.command === 'help') {
    await sendTelegramReply(fetchImpl, botToken, chatId, [
      'Lệnh điều khiển ERP Auto Link:',
      '- /run : Chạy đồng bộ & ghi vào Sheet (LIVE)',
      '- /run dry : Chạy thử không ghi Sheet (DRY_RUN)',
      '- /run MA_LOP_1,MA_LOP_2 : Chỉ chạy các mã lớp chỉ định',
      '- /clear_status : Xóa các ô chỉ có trạng thái đã kết thúc',
      '- /status : Xem 3 lần chạy gần nhất',
    ].join('\n'));
    return { handled: true, command: 'help' };
  }

  if (parsed.command === 'status') {
    const runs = await fetchLatestRuns(fetchImpl, { githubToken, githubRepo });
    const lines = runs.length
      ? runs.map((r) => `- #${r.run_number}: ${r.status}${r.conclusion ? ` (${r.conclusion})` : ''}`)
      : ['Chưa có lần chạy nào.'];
    await sendTelegramReply(fetchImpl, botToken, chatId, ['3 lần chạy gần nhất:', ...lines].join('\n'), {
      inline_keyboard: [[{ text: 'Mở GitHub Actions', url: actionsUrl }]],
    });
    return { handled: true, command: 'status' };
  }

  const payload = buildDispatchPayload(parsed, githubRef);
  await triggerGithubWorkflow(fetchImpl, { githubToken, githubRepo, payload });

  const modeLabel = parsed.command === 'clear_status'
    ? 'CLEAR_STATUS_ONLY'
    : parsed.dryRun ? 'DRY_RUN' : 'LIVE';
  const scopeLabel = parsed.retryClasses?.length ? ` | Lớp: ${parsed.retryClasses.join(', ')}` : '';
  const rerunData = parsed.command === 'run'
    ? `rerun:${parsed.dryRun ? 'DRY' : 'LIVE'}${parsed.retryClasses?.length ? `:${parsed.retryClasses.join(',')}` : ''}`
    : '';
  const buttons = [{ text: 'Xem tiến trình trên GitHub', url: actionsUrl }];
  if (rerunData && rerunData.length <= 64) {
    buttons.unshift({ text: 'Chạy lại ngay', callback_data: rerunData });
  }
  await sendTelegramReply(
    fetchImpl,
    botToken,
    chatId,
    `Đã kích hoạt workflow (${modeLabel}${scopeLabel}).`,
    { inline_keyboard: [buttons] },
  );
  return { handled: true, command: parsed.command, payload };
}

export function createWorkerHandler(fetchImpl = fetch) {
  return async (request, env) => {
    if (request.method !== 'POST') {
      return new Response('OK', { status: 200 });
    }
    const expectedSecret = String(env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
    if (expectedSecret) {
      const provided = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
      if (provided !== expectedSecret) return new Response('Unauthorized', { status: 401 });
    }
    try {
      const update = await request.json();
      await handleTelegramUpdate(update, env, fetchImpl);
      return new Response('OK', { status: 200 });
    } catch (error) {
      return new Response(`Error: ${error.message}`, { status: 500 });
    }
  };
}

export default {
  fetch: createWorkerHandler(),
};
