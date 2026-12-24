import { useId, type ReactNode } from "react";
import { View } from "react-native";
import Svg, { Defs, Path, Pattern, Rect } from "react-native-svg";
import { fraction, taka } from "../lib/money";
import { Money, Txt } from "./kit";
import { useTheme } from "./theme";

/** The one amount a screen is about. */
export function BigAmount({ label, amount, children }: { label: string; amount: string | bigint; children?: ReactNode }) {
  const text = taka(amount);
  return (
    <View style={{ gap: 2 }}>
      <Txt color="stageMuted" weight={500}>{label}</Txt>
      {/* It gets smaller before it breaks, because an amount on two lines is easy to misread. */}
      <Money size="hero" weight={600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.3} style={{ letterSpacing: -1.2, ...(text.length > 14 ? { fontSize: 34, lineHeight: 42 } : {}) }}>{text}</Money>
      {children}
    </View>
  );
}

export type Part = { label: string; amount: bigint; tone: "solid" | "soft" | "paper" };
/** One whole split into parts. Solid is money that is there. Stripes are a gain that exists only on paper, as on the website. */
export function Split({ parts }: { parts: Part[] }) {
  const { colors } = useTheme();
  const id = `paper${useId().replace(/\W/g, "")}`;
  const shown = parts.filter((p) => p.amount > 0n);
  const whole = shown.reduce((sum, p) => sum + p.amount, 0n);
  if (shown.length === 0) return null;
  const fill = (tone: Part["tone"]) =>
    tone === "paper" ? (
      <Svg width="100%" height="100%">
        <Defs><Pattern id={id} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><Path d="M1 0v5" stroke={colors.primary} strokeWidth={2} /></Pattern></Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    ) : <View style={{ flex: 1, backgroundColor: colors.primary, opacity: tone === "soft" ? 0.5 : 1 }} />;
  return (
    <View style={{ gap: 12 }}>
      <View aria-hidden style={{ flexDirection: "row", height: 12, gap: 2, borderRadius: 6, overflow: "hidden" }}>
        {shown.map((p) => <View key={p.label} style={{ flexGrow: fraction(p.amount, whole), flexBasis: 0, minWidth: 4 }}>{fill(p.tone)}</View>)}
      </View>
      <View style={{ gap: 6 }}>
        {shown.map((p) => (
          <View key={p.label} style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <View aria-hidden style={{ width: 11, height: 11, borderRadius: 3, overflow: "hidden" }}>{fill(p.tone)}</View>
            <Txt size="sm" color="stageMuted" style={{ flex: 1 }}>{p.label}</Txt>
            <Money size="sm">{taka(p.amount)}</Money>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A few numbers side by side, two in a row. A long amount gets a row of its own, because it must not break. */
export function Figures({ items }: { items: { label: string; value: string; note?: ReactNode }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 18, columnGap: 16 }}>
      {items.map(({ label, value, note }) => (
        <View key={label} style={{ flexGrow: 1, flexBasis: value.length > 12 ? "100%" : 128, gap: 1 }}>
          <Txt size="sm" color="muted">{label}</Txt>
          <Money size="xl" numberOfLines={1} adjustsFontSizeToFit>{value}</Money>
          {typeof note === "string" ? <Txt size="sm" color="muted">{note}</Txt> : note}
        </View>
      ))}
    </View>
  );
}
