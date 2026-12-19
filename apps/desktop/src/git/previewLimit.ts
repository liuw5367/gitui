// 在拆行和原生排版前扫描，避免短行密集或单行过长的内容耗尽内存。
export function previewLimit(text:string) {
  let lines=0;
  for (let start=0;start<text.length;) {
    if (++lines>50000) return "Too many lines to preview";
    const end=text.indexOf("\n",start);
    if ((end<0?text.length:end)-start>32768) return "Line too long to preview";
    if (end<0) break;
    start=end+1;
  }
}
