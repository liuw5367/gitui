import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "nsh-ui";
import { signal } from "nsh";
import { Button } from "./Controls";
import { chinese, t } from "../settings/i18n";

export function ResetPaths(p: { reset: () => void; custom: boolean }) {
  const open = signal(false);
  function confirm() {
    if (!open()) return;
    open.set(false);
    p.reset();
  }
  return (
    <>
      <Button label="Reset paths" action={() => (p.custom ? open.set(true) : p.reset())} />
      <AlertDialog open={open()} onOpenChange={(e) => open.set(e.open)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {chinese() ? "重置工具路径？" : "Reset tool paths?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {chinese()
                ? "清除自定义路径，重新检测系统中的 Git、Node 和 npx。"
                : "Clear custom paths and detect Git, Node and npx on the system."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onPress={() => open.set(false)}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onPress={confirm}>{t("Reset")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
