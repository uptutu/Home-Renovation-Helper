/* 路由跳转：只有哈希一个入口，页面之间不直接互相引用 */

export function go(path) {
  const next = '#/' + String(path).replace(/^#?\/?/, '');
  if (location.hash === next) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = next;
}

/** 读取当前地址里的查询参数，例如 #/stage/3?check=7 → { check: '7' } */
export function query() {
  const i = location.hash.indexOf('?');
  return i < 0 ? {} : Object.fromEntries(new URLSearchParams(location.hash.slice(i + 1)));
}
