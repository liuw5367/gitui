// 历史文件通过管道直接写入私有临时目录，不把二进制字节转换成 JS 字符串。
// 只接受预览时固定的对象 ID，禁止覆盖已有路径；打开的只读副本由系统临时目录回收。
export const exportScript = `
ObjC.import("Foundation");
function run(args){
 const [root,oid,git,name,dest]=args;
 const fm=$.NSFileManager.defaultManager,err=Ref();
 const folder=ObjC.unwrap($.NSTemporaryDirectory())+"/gitui-"+ObjC.unwrap($.NSUUID.UUID.UUIDString);
 if(!fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder,false,$({NSFilePosixPermissions:448}),err))throw Error("Cannot create temporary folder");
 const output=folder+"/"+name;
 let keep=false;
 try{
 if(!fm.createFileAtPathContentsAttributes(output,$.NSData.data,$.NSDictionary.dictionary))throw Error("Cannot prepare export");
 const handle=$.NSFileHandle.fileHandleForWritingAtPath(output);
 try{
 const task=$.NSTask.alloc.init;
 task.launchPath=git;
 task.arguments=["--no-replace-objects","-C",root,"cat-file","blob",oid];
 task.standardOutput=handle;
 task.launch;
 task.waitUntilExit;
 if(task.terminationStatus!==0)throw Error("Cannot export Git object");
 }finally{handle.closeFile}
 if(dest){
 if(!fm.copyItemAtPathToPathError(output,dest,err))throw Error("Cannot export to this path. Choose a new file name.");
 }else{
 if(!fm.setAttributesOfItemAtPathError($({NSFilePosixPermissions:256}),output,err))throw Error("Cannot protect temporary copy");
 keep=true;
 }
 return JSON.stringify(dest||output);
 }finally{if(!keep)fm.removeItemAtPathError(folder,null)}
}
`;
