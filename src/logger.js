/**
 * 极简 logger：默认静默，可注入自定义 logger。
 * 消除对宿主项目私有 logger 的依赖。
 */

let activeLogger = null;

/** 注入 logger（形如 console 的对象：{ warn, info, debug, error }）。 */
export function setLogger(logger) {
  activeLogger = logger || null;
}

function write(level, args) {
  if (!activeLogger || typeof activeLogger[level] !== 'function') return;
  activeLogger[level](...args);
}

export const logger = {
  warn: (...args) => write('warn', args),
  info: (...args) => write('info', args),
  debug: (...args) => write('debug', args),
  error: (...args) => write('error', args),
};
