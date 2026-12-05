// Electron 32 起 File.path 被移除了：渲染进程能拿到真实磁盘路径的唯一办法是在预加载里用 webUtils。
// 参考片「剪同款」要拿视频的绝对路径交给本机 ffprobe，所以这里把 pathForFile 暴露给页面。
const { contextBridge, webUtils } = require('electron');

contextBridge.exposeInMainWorld('aijian', {
  // 传一个 File，返回它在磁盘上的绝对路径；拿不到就返回空串（页面会退回到上传后再分析）
  pathForFile(file) {
    try {
      return (file && webUtils.getPathForFile(file)) || '';
    } catch {
      return '';
    }
  },
});
