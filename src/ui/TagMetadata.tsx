import { Text } from "nsh";
import { DescriptionList, DescriptionItem, DescriptionTerm, DescriptionDetails } from "nsh-ui";
import { chinese, t } from "../settings/i18n";
import { colors } from "../design/theme";
import { Selectable } from "./Copy";

export function TagMetadata(p: { fields: string[] }) {
  const labels = () => [
    chinese() ? "标签创建者" : "Tagger",
    t("Date"),
    chinese() ? "附注" : "Message",
  ];
  return (
    <Selectable>
      <DescriptionList orientation="vertical" size="sm">
        <Each of={p.fields}>
          {(field, i) => (
            <DescriptionItem>
              <DescriptionTerm>{labels()[i()]}</DescriptionTerm>
              <DescriptionDetails>
                <Text style={{ color: colors().ink }}>{field() || "—"}</Text>
              </DescriptionDetails>
            </DescriptionItem>
          )}
        </Each>
      </DescriptionList>
    </Selectable>
  );
}
