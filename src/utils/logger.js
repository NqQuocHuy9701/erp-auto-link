const levels = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger(level = 'info', sink = console) {
  const threshold = levels[level] ?? levels.info;
  return Object.freeze(Object.fromEntries(
    Object.entries(levels).map(([name, priority]) => [name, (message, details) => {
      if (priority < threshold) return;
      const suffix = details === undefined ? '' : ` ${JSON.stringify(details)}`;
      sink[name === 'debug' ? 'log' : name](`[${new Date().toISOString()}] ${name.toUpperCase()} ${message}${suffix}`);
    }]),
  ));
}
