function parseTelegramOtpReply(text) {
  const value = String(text ?? '').trim();
  if (/^\/cancel(?:@\w+)?$/iu.test(value)) return { cancelled: true };
  const match = value.match(/^(?:\/otp\s+)?(\d{6})$/u);
  return match ? { code: match[1] } : null;
}

export { parseTelegramOtpReply };

export async function telegramCall(botToken, method, body, timeoutMs = 25_000) {
  let response;
  try {
    response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const causeCode = error?.cause?.code ?? error?.code ?? error?.name ?? 'unknown';
    throw new Error(`Telegram ${method} network request failed or timed out (cause: ${String(causeCode).slice(0, 48)}).`);
  }
  if (!response.ok) throw new Error(`Telegram ${method} request failed (HTTP ${response.status}).`);
  const result = await response.json();
  if (!result.ok) throw new Error(`Telegram ${method} returned an unsuccessful response.`);
  return result.result;
}

export async function retryTelegramGetUpdates(request, { maxAttempts = 6, baseDelayMs = 2_000, deadline = Infinity } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const isConflict = /getUpdates request failed \(HTTP 409\)/u.test(String(error?.message ?? error));
      if (!isConflict) throw error;
      const remainingMs = deadline - Date.now();
      if (attempt === maxAttempts || remainingMs <= 0) {
        throw new Error('Telegram has another active getUpdates poller (HTTP 409). Stop the other poller and run again.');
      }
      const delayMs = Math.min(baseDelayMs * attempt, remainingMs);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error('Telegram getUpdates retry loop ended unexpectedly.');
}

function maskSecretForActions(value) {
  if (process.env.GITHUB_ACTIONS === 'true') process.stdout.write(`::add-mask::${value}\n`);
}

export async function requestOtpViaTelegram({ botToken, chatId, waitSeconds = 180 }) {
  if (!botToken || !chatId) throw new Error('Telegram bot token and authorized chat ID are required for OTP handling.');
  if (!Number.isInteger(waitSeconds) || waitSeconds < 30 || waitSeconds > 300) {
    throw new Error('OTP_WAIT_SECONDS must be between 30 and 300.');
  }

  const getUpdates = (body, timeoutMs) => retryTelegramGetUpdates(
    () => telegramCall(botToken, 'getUpdates', body, timeoutMs),
  );
  const pending = await getUpdates({ timeout: 0 });
  let offset = pending.reduce((next, update) => Math.max(next, update.update_id + 1), 0);
  await telegramCall(botToken, 'sendMessage', {
    chat_id: chatId,
    text: `ERP needs an authenticator code. Reply with /otp followed by the 6-digit code within ${waitSeconds} seconds. Reply /cancel to stop.`,
  });

  const deadline = Date.now() + waitSeconds * 1000;
  const getUpdatesWithDeadline = (body, timeoutMs) => retryTelegramGetUpdates(
    () => telegramCall(botToken, 'getUpdates', body, timeoutMs),
    { deadline },
  );
  while (Date.now() < deadline) {
    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    const updates = await getUpdatesWithDeadline({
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
      const reply = parseTelegramOtpReply(message.text);
      if (reply?.cancelled) {
        throw new Error('OTP entry was cancelled from the authorized Telegram chat.');
      }
      if (!reply?.code) continue;

      maskSecretForActions(reply.code);
      try {
        await telegramCall(botToken, 'deleteMessage', { chat_id: chatId, message_id: message.message_id });
      } catch {
        // Message deletion is best effort; the OTP itself is never logged.
      }
      await telegramCall(botToken, 'sendMessage', { chat_id: chatId, text: 'Code received. Continuing ERP sign-in.' });
      return reply.code;
    }
  }

  await telegramCall(botToken, 'sendMessage', { chat_id: chatId, text: 'OTP wait timed out. The ERP sign-in was stopped; run the workflow again.' });
  throw new Error('Timed out waiting for an authenticator code from the authorized Telegram chat.');
}
