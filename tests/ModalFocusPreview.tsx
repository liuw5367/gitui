import { mount, signal, View } from "nsh";
import { Button, Label } from "../src/ui/Controls";
import { Modal, ModalFooter, ModalHeading } from "../src/ui/Dialog";

mount(() => {
  const open = signal(true);
  const result = signal("");
  return (
    <View class="flex-1 p-4 gap-2">
      <Label text={result()} />
      <If when={open()}>
        <Modal label="Unavailable confirmation" width={360} close={() => open.set(false)}>
          <ModalHeading icon="CircleAlert" text="Unavailable confirmation" />
          <ModalFooter>
            <Button
              dialog
              label="Cancel"
              action={() => {
                result.set("Cancelled");
                open.set(false);
              }}
            />
            <Button dialog primary label="Confirm" disabled dialogKey="enter" action={() => {}} />
          </ModalFooter>
        </Modal>
      </If>
    </View>
  );
});
