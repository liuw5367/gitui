// Shell 的普通删除可能在回收站不可用时直接删除。用 IFileOperation 请求回收，
// 在 PreDeleteItem 检查实际传输标志，并核对完成回调与取消状态。
// COM 方法必须按 Windows SDK shobjidl_core.h 的虚表顺序声明，未调用的槽位只占位。
export const recycleSetup = `
if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($root)).DriveType -ne [IO.DriveType]::Fixed) {
  throw 'Recycle Bin unavailable on this drive'
}
$source = @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface FileOperation {
  void Advise(); void Unadvise(); void SetOperationFlags(uint flags);
  void SetProgressMessage(); void SetProgressDialog(); void SetProperties(); void SetOwnerWindow();
  void ApplyPropertiesToItem(); void ApplyPropertiesToItems(); void RenameItem(); void RenameItems();
  void MoveItem(); void MoveItems(); void CopyItem(); void CopyItems();
  void DeleteItem(IntPtr item, [MarshalAs(UnmanagedType.Interface)] Progress sink);
  void DeleteItems(); void NewItem(); void PerformOperations();
  void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
}
[ComVisible(true), Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Progress {
  void StartOperations(); void FinishOperations(int result);
  void PreRenameItem(uint f,IntPtr a,IntPtr b);
  void PostRenameItem(uint f,IntPtr a,IntPtr b,int hr,IntPtr c);
  void PreMoveItem(uint f,IntPtr a,IntPtr b,IntPtr c);
  void PostMoveItem(uint f,IntPtr a,IntPtr b,IntPtr c,int hr,IntPtr d);
  void PreCopyItem(uint f,IntPtr a,IntPtr b,IntPtr c);
  void PostCopyItem(uint f,IntPtr a,IntPtr b,IntPtr c,int hr,IntPtr d);
  void PreDeleteItem(uint flags,IntPtr item);
  void PostDeleteItem(uint flags,IntPtr item,int hr,IntPtr result);
  void PreNewItem(uint f,IntPtr a,IntPtr b);
  void PostNewItem(uint f,IntPtr a,IntPtr b,IntPtr c,uint attr,int hr,IntPtr d);
  void UpdateProgress(uint total,uint done); void ResetTimer(); void PauseTimer(); void ResumeTimer();
}
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public class Recycle : Progress {
  [DllImport("shell32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, PreserveSig=false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, out IntPtr item);
  bool completed;
  public void PreDeleteItem(uint flags,IntPtr item) {
    const uint TSF_DELETE_RECYCLE_IF_POSSIBLE = 0x80;
    if ((flags & TSF_DELETE_RECYCLE_IF_POSSIBLE) == 0) throw new OperationCanceledException();
  }
  public void PostDeleteItem(uint flags,IntPtr item,int hr,IntPtr result) { completed = hr == 0; }
  public static void Move(string path) {
    var cls = Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09"));
    var op = (FileOperation)Activator.CreateInstance(cls);
    var iid = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe");
    IntPtr item = IntPtr.Zero;
    try {
      SHCreateItemFromParsingName(path,IntPtr.Zero,ref iid,out item);
      const uint RECYCLEONDELETE=0x80000, WANTNUKEWARNING=0x4000, NO_CONNECTED_ELEMENTS=0x2000;
      const uint EARLYFAILURE=0x100000, NOERRORUI=0x400, SILENT=4, NOCONFIRMATION=16;
      op.SetOperationFlags(RECYCLEONDELETE | WANTNUKEWARNING | NO_CONNECTED_ELEMENTS |
                           EARLYFAILURE | NOERRORUI | SILENT | NOCONFIRMATION);
      var sink = new Recycle();
      op.DeleteItem(item,sink);
      op.PerformOperations();
      bool aborted;
      op.GetAnyOperationsAborted(out aborted);
      if (aborted || !sink.completed) throw new OperationCanceledException("Cannot move to Recycle Bin");
    } finally {
      if (item != IntPtr.Zero) Marshal.Release(item);
      Marshal.ReleaseComObject(op);
    }
  }
  public void StartOperations(){} public void FinishOperations(int result){}
  public void PreRenameItem(uint f,IntPtr a,IntPtr b){}
  public void PostRenameItem(uint f,IntPtr a,IntPtr b,int hr,IntPtr c){}
  public void PreMoveItem(uint f,IntPtr a,IntPtr b,IntPtr c){}
  public void PostMoveItem(uint f,IntPtr a,IntPtr b,IntPtr c,int hr,IntPtr d){}
  public void PreCopyItem(uint f,IntPtr a,IntPtr b,IntPtr c){}
  public void PostCopyItem(uint f,IntPtr a,IntPtr b,IntPtr c,int hr,IntPtr d){}
  public void PreNewItem(uint f,IntPtr a,IntPtr b){}
  public void PostNewItem(uint f,IntPtr a,IntPtr b,IntPtr c,uint attr,int hr,IntPtr d){}
  public void UpdateProgress(uint total,uint done){} public void ResetTimer(){}
  public void PauseTimer(){} public void ResumeTimer(){}
}
'@
Add-Type -TypeDefinition $source
`;
