import { mount } from "nsh";
import { Feedback } from "../src/ui/Feedback";
import { Gallery } from "../src/ui/Gallery";
mount(() => <Feedback render={Gallery} />);
