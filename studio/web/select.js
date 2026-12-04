// 框选的几何计算（纯函数，浏览器和测试共用）
/**
 * 两个矩形是否相交
 * @param {{x:number,y:number,w:number,h:number}} a
 * @param {{x:number,y:number,w:number,h:number}} b
 */
export function rectsIntersect(a, b) {
  if (a.w <= 0 || a.h <= 0 || b.w <= 0 || b.h <= 0) return false;
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** 把起止两点变成一个正矩形 */
export function rectFromPoints(x1, y1, x2, y2) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

/**
 * 挑出与选框相交的片段
 * @param {Array<{trackId:string, clipId:string, x:number, y:number, w:number, h:number}>} boxes
 * @param {{x:number,y:number,w:number,h:number}} rect
 */
export function clipsInRect(boxes, rect) {
  if (!rect || rect.w <= 0 || rect.h <= 0) return [];
  return boxes.filter((b) => rectsIntersect(b, rect)).map((b) => ({ trackId: b.trackId, clipId: b.clipId }));
}
