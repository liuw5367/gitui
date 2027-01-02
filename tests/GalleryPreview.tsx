import { mount } from "nsh";
import { Feedback } from "../src/ui/Feedback";
import { Gallery } from "../src/ui/Gallery";
import { installUiTheme } from "../src/design/uiTheme";
mount(() => {
  installUiTheme();
  return <Feedback render={Gallery} />;
});
