import { token } from "nsh";
import { Card, CardContent } from "nsh-ui";
import type { JSX } from "nsh/types";

export function SettingsCard(p: { children?: JSX.Element }) {
  return (
    <Card>
      <CardContent style={{ gap: token("card-gap") }}>{p.children}</CardContent>
    </Card>
  );
}
