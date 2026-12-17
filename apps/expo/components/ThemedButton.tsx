import type { PressableProps } from "react-native";
import { Button } from "@/components/ui/Button";

/**
 * Legacy API kept for compatibility — renders the shared tactile
 * `components/ui/Button` (press scale, loading morph, haptics).
 * New code should import `Button` directly.
 */
export type ThemedButtonProps = {
	/** @deprecated colours come from the theme. */
	lightColor?: string;
	/** @deprecated colours come from the theme. */
	darkColor?: string;
	onPress?: PressableProps["onPress"];
	title: string;
	loading?: boolean;
	loadingTitle?: string;
	variant?: "primary" | "secondary";
};

export function ThemedButton(props: ThemedButtonProps) {
	return (
		<Button
			title={props.title}
			onPress={props.onPress ?? undefined}
			variant={props.variant ?? "primary"}
			status={props.loading ? "loading" : "idle"}
			loadingTitle={props.loadingTitle}
			style={{ flex: 1 }}
		/>
	);
}
