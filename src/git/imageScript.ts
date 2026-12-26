// process 的 stdout 只能接收文本。固定的 macOS 脚本读取字节并输出一张静态 PNG，
// 路径和已解析的对象 ID 均经 argv 传入，不解释为脚本或 shell 命令。
export const imageScript = `
ObjC.import("Foundation");
ObjC.import("ImageIO");
ObjC.bindFunction("open",["int",["char *","int"]]);
function run(args) {
  const root=args[0], path=args[1], oid=args[2], max=4*1024*1024;
  let data;
  if (oid) {
    const task=$.NSTask.alloc.init, pipe=$.NSPipe.pipe;
    task.launchPath=args[4];
    task.arguments=["--no-replace-objects","-C",root,"cat-file","blob",oid];
    task.standardOutput=pipe;
    task.launch;
    data=pipe.fileHandleForReading.readDataToEndOfFile;
    task.waitUntilExit;
    if (task.terminationStatus!==0) throw Error("Cannot read Git image");
  } else {
    const file=root+"/"+path;
    const attr=$.NSFileManager.defaultManager.attributesOfItemAtPathError(file,null);
    if (!attr || attr.isNil() || ObjC.unwrap(attr.objectForKey("NSFileType"))!=="NSFileTypeRegular")
      return JSON.stringify({message:"Not a regular file"});
    const size=Number(ObjC.unwrap(attr.objectForKey("NSFileSize")));
    if (args[3]==="size") return JSON.stringify({size,access:Number(ObjC.unwrap(attr.objectForKey("NSFilePosixPermissions"))).toString(8)});
    if (size>max) return JSON.stringify({size,message:"Image exceeds 4 MiB"});
    // Darwin O_NOFOLLOW_ANY 和 O_NONBLOCK，拒绝路径中的符号链接，避免被管道阻塞。
    const fd=$.open(file,0x20000004);
    if (fd<0) throw Error("Cannot open image safely");
    const handle=$.NSFileHandle.alloc.initWithFileDescriptorCloseOnDealloc(fd,true);
    try { data=handle.readDataOfLength(max+1); } finally { handle.closeFile; }
  }
  const size=Number(data.length);
  if (size>max) return JSON.stringify({size,message:"Image exceeds 4 MiB"});
  if (!size) return JSON.stringify({size,message:"Empty file"});
  const source=$.CGImageSourceCreateWithData(data,null);
  if (!source || !Number($.CGImageSourceGetCount(source))) return JSON.stringify({size,message:"Invalid image"});
  const type=ObjC.unwrap(ObjC.castRefToObject($.CGImageSourceGetType(source)));
  const format={"public.png":"PNG","public.jpeg":"JPEG","com.compuserve.gif":"GIF","org.webmproject.webp":"WebP","com.microsoft.bmp":"BMP","com.microsoft.ico":"ICO","com.apple.icns":"ICNS","public.tiff":"TIFF","public.heic":"HEIC","public.heif":"HEIF","public.avif":"AVIF"}[type];
  if (!format) return JSON.stringify({size,message:"Unsupported image"});
  const props=ObjC.castRefToObject($.CGImageSourceCopyPropertiesAtIndex(source,0,null));
  const width=Number(ObjC.unwrap(props.objectForKey("PixelWidth")));
  const height=Number(ObjC.unwrap(props.objectForKey("PixelHeight")));
  if (!(width>0 && height>0 && width<=16384 && height<=16384 && width*height<=12000000))
    return JSON.stringify({size,message:"Image dimensions exceed preview limit"});
  const png=$.NSMutableData.data;
  const output=$.CGImageDestinationCreateWithData(png,$("public.png"),1,null);
  // 双栏默认按缩略图显示，限制原生图片缓存占用。手动缩放时仍读取原图。
  const previewLimit=args[3]==="pair"?512:1024;
  const reduced=(args[3]==="fit" || args[3]==="pair") && Math.max(width,height)>previewLimit;
  if (reduced) {
    const options=$.NSMutableDictionary.dictionary;
    options.setObjectForKey($(true),ObjC.castRefToObject($.kCGImageSourceCreateThumbnailFromImageAlways));
    options.setObjectForKey($(previewLimit),ObjC.castRefToObject($.kCGImageSourceThumbnailMaxPixelSize));
    const thumb=$.CGImageSourceCreateThumbnailAtIndex(source,0,options);
    if (!thumb) return JSON.stringify({size,message:"Cannot generate preview"});
    $.CGImageDestinationAddImage(output,thumb,null);
  } else {
    $.CGImageDestinationAddImageFromSource(output,source,0,null);
  }
  if (!$.CGImageDestinationFinalize(output) || Number(png.length)>8*1024*1024)
    return JSON.stringify({size,message:"Cannot render within preview limit"});
  return JSON.stringify({size,width,height,format,reduced,base64:ObjC.unwrap(png.base64EncodedStringWithOptions(0))});
}`;
