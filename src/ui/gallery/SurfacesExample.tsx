import { signal, token, View } from "nsh";
import { Button as UiButton, Card, CardContent, Popover, PopoverTitle } from "nsh-ui";
import { Button, Label } from "../Controls";
import { Modal } from "../Dialog";

export function SurfacesExample() {
  const open = signal(false);
  return (
    <View class="gap-4">
      <Card>
        <CardContent style={{ gap: token("card-gap") }}>
          <Label bold text="Card" />
          <Label
            size="meta"
            tone="muted"
            text={`Padding ${token("card-padding")} · gap ${token("card-gap")} · radius ${token("card-radius")}`}
          />
        </CardContent>
      </Card>
      <View class="flex-row gap-2">
        <Popover trigger={<UiButton variant="outline">Open popover</UiButton>}>
          <PopoverTitle>Popover</PopoverTitle>
          <Label size="meta" text={`Padding ${token("popover-padding")}`} />
        </Popover>
        <Button label="Open dialog" action={() => open.set(true)} />
      </View>
      <If when={open()}>
        <Modal label="Surface example" width={360} close={() => open.set(false)}>
          <Label bold text="Dialog" />
          <Label size="meta" tone="muted" text={`Padding ${token("dialog-padding")}`} />
          <View class="flex-row">
            <Button label="Close example" action={() => open.set(false)} />
          </View>
        </Modal>
      </If>
    </View>
  );
}
