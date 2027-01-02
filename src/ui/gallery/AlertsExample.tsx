import { signal, View } from "nsh";
import { Alert, AlertDescription, AlertTitle } from "nsh-ui";
import { Label, Segments } from "../Controls";
import { StatusBadge } from "../StatusBadge";

export function AlertsExample() {
  const variant = signal<"Warning" | "Error">("Warning");
  return (
    <View class="gap-3">
      <Label bold text="Persistent notice" />
      <View style={{ width: 230 }}>
        <Segments
          label="Alert severity"
          options={["Warning", "Error"]}
          value={variant()}
          change={(v) => variant.set(v === "Error" ? "Error" : "Warning")}
        />
      </View>
      <Alert
        variant={variant() === "Warning" ? "warning" : "destructive"}
        icon={variant() === "Warning" ? "triangle-alert" : "octagon-x"}
        role="none"
      >
        <AlertTitle>
          {variant() === "Warning" ? "History will change" : "Branch unavailable"}
        </AlertTitle>
        <AlertDescription>
          {variant() === "Warning"
            ? "This rewrites local history. Published commits may require a force push."
            : "The branch could not be read. Refresh the repository and try again."}
        </AlertDescription>
      </Alert>
      <Label bold text="Status badges" />
      <View class="flex-row flex-wrap gap-2">
        <StatusBadge tone="positive" text="Available" />
        <StatusBadge tone="modified" text="Pending" />
        <StatusBadge tone="negative" text="Unavailable" />
      </View>
    </View>
  );
}
