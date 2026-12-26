// 模板路径来自 Git 配置。只读取普通 UTF-8 小文件，不执行模板，不读取设备和管道。
export const templateScript = `
ObjC.import("Foundation");
function run(args){
 const path=args[0], fm=$.NSFileManager.defaultManager;
 const attrs=fm.attributesOfItemAtPathError(path,null);
 if(!attrs||attrs.isNil()||ObjC.unwrap(attrs.objectForKey("NSFileType"))!=="NSFileTypeRegular")throw Error("Cannot read commit template: "+path);
 if(Number(ObjC.unwrap(attrs.objectForKey("NSFileSize")))>131072)throw Error("Commit template exceeds 128 KiB");
 const text=$.NSString.stringWithContentsOfFileEncodingError(path,$.NSUTF8StringEncoding,null);
 if(!text||text.isNil())throw Error("Expected a UTF-8 commit template");
 return JSON.stringify(ObjC.unwrap(text));
}`;
