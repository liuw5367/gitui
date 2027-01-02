import { Scroll, signal, View } from "nsh";
import { Button, Label } from "./Controls";
import { ModalHeading, ModalFooter, Modal } from "./Dialog";
import { ErrorDetails } from "./ErrorDetails";
import { FeedbackContext, FeedbackExamples } from "./Feedback";

export function FeedbackGallery() {
  const notify = FeedbackContext(),
    scene = signal(""),
    result = signal("Ready");
  const close = () => scene.set("");
  const finish = (text: string) => {
    close();
    result.set(text);
  };
  return (
    <View class="gap-3">
      <Label text="Notifications" bold />
      <FeedbackExamples />
      <View class="flex-row flex-wrap gap-2">
        <Button
          label="Long message"
          action={() =>
            notify(
              "The remote branch has new commits. Fetch the latest changes and compare both versions before pushing again.",
              "warning",
            )
          }
        />
        <Button
          label="With action"
          action={() =>
            notify("Filter cleared", "success", 6000, {
              label: "Undo",
              run: () => result.set("Filter restored"),
            })
          }
        />
      </View>
      <Label text="Git errors" bold />
      <View class="flex-row flex-wrap gap-2">
        <Each of={["Push failure", "Multiple errors"]}>
          {(title) => <Button label={title()} action={() => scene.set(title())} />}
        </Each>
      </View>
      <Label text={result()} tone="muted" />
      <If when={!!scene()}>
        <Modal label={scene()} width={460} close={close}>
          <ModalHeading icon="CircleAlert" tone="negative" text={scene()} />
          <Scroll class="shrink">
            <View class="gap-3">
              <ErrorDetails
                title="Push"
                message={
                  " ! [rejected] main -> main (non-fast-forward)\nerror: failed to push some refs to 'origin'"
                }
              />
              <If when={scene() === "Multiple errors"}>
                <ErrorDetails
                  title="Fetch"
                  message="fatal: Authentication failed for remote 'upstream'"
                />
              </If>
            </View>
          </Scroll>
          <ModalFooter class="flex-row flex-wrap gap-2 justify-end">
            <Button dialog label="View Git Console" action={() => finish("Console requested")} />
            <Button dialog label="Retry push" action={() => finish("Retry requested")} />
            <Button dialog primary dialogKey="enter" label="OK" action={close} />
          </ModalFooter>
        </Modal>
      </If>
    </View>
  );
}
