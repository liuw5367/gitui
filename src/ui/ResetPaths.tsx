import { signal, effect, keymap } from "nsh";
import { Button, Label } from "./Controls";
import { Modal, ModalBody, ModalFooter, ModalHeading } from "./Dialog";
import { chinese, t } from "../settings/i18n";

export function ResetPaths(p: { reset: () => void; custom: boolean }) {
  const open = signal(false);
  function confirm() {
    if (!open()) return;
    open.set(false);
    p.reset();
  }
  // 设置窗口也绑定了 Esc，弹层打开时优先处理弹层的按键。
  effect(() => {
    if (!open()) return;
    const options = { when: "always", overFocused: true } as const;
    const cancel = keymap.bind("escape", () => open.set(false), options);
    const submit = keymap.bind("enter", confirm, options);
    return () => {
      cancel();
      submit();
    };
  });
  return (
    <>
      <Button label="Reset paths" action={() => (p.custom ? open.set(true) : p.reset())} />
      <If when={open()}>
        <Modal
          label={chinese() ? "重置工具路径？" : "Reset tool paths?"}
          width={360}
          close={() => open.set(false)}
          closeOnBackdropPress={false}
        >
          <ModalHeading
            icon="Settings2"
            text={chinese() ? "重置工具路径？" : "Reset tool paths?"}
          />
          <ModalBody>
            <Label
              wrap
              text={
                chinese()
                  ? "清除自定义路径，重新检测系统中的 Git、Node 和 npx。"
                  : "Clear custom paths and detect Git, Node and npx on the system."
              }
            />
          </ModalBody>
          <ModalFooter>
            <Button dialog label="Cancel" action={() => open.set(false)} />
            <Button dialog primary label="Reset" action={confirm} />
          </ModalFooter>
        </Modal>
      </If>
    </>
  );
}
