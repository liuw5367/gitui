import { mount, Storage, View } from "nsh";
import { draftHeight } from "../src/repository/draftHeight";
import { useTestStorage } from "../src/settings/storage";
import { CommitMessage } from "../src/ui/CommitMessage";

useTestStorage(Storage);

function Preview() {
  return (
    <View class="flex-1 p-3">
      <CommitMessage
        label="Draft"
        placeholder="Commit message"
        value=""
        edit={() => {}}
        height={draftHeight}
      />
    </View>
  );
}

mount(Preview);
