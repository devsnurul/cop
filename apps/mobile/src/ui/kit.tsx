import { ChevronRight, CloudOff, ExternalLink } from "./icons";
import type { UseInfiniteQueryResult, UseQueryResult } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useFocusEffect } from "@react-navigation/native";
import type { LucideIcon } from "lucide-react-native";
import { Children, Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ORIGIN } from "../env";
import { useOver } from "./over-sheet";
import { ApiFailure, codeOf, messageOf } from "../lib/api";
import { formatMoment } from "../lib/dates";
import { fraction } from "../lib/money";
import { useTheme, type Colors } from "./theme";

export type Weight = 400 | 500 | 600 | 700;
export const font = (weight: Weight) => `Anek-${weight}`;
/** Size and line height. A step is a little larger than usual, because Anek is drawn small. */
const SIZES = { xs: [13, 18], sm: [15, 21], base: [17, 24], lg: [19, 26], xl: [23, 29], "2xl": [28, 34], hero: [42, 50] } as const;
type Size = keyof typeof SIZES;

type TxtProps = TextProps & { size?: Size; weight?: Weight; color?: keyof Colors; center?: boolean };
export function Txt({ size = "base", weight = 400, color = "foreground", center, style, ...props }: TxtProps) {
  const { colors } = useTheme();
  const [fontSize, lineHeight] = SIZES[size];
  return <Text {...props} style={[{ fontFamily: font(weight), fontSize, lineHeight, color: colors[color], letterSpacing: fontSize >= 23 ? -0.4 : 0 }, center && { textAlign: "center" }, style]} />;
}
/** Digits of one width, so amounts under each other line up. */
export const Money = ({ style, ...props }: TxtProps) => <Txt weight={600} {...props} style={[{ fontVariant: ["tabular-nums"] }, style]} />;
export const Heading = (props: TxtProps) => <Txt accessibilityRole="header" size="lg" weight={600} {...props} />;

/** Pulling down loads what is on screen again. Coming back to a tab does it too, when it is older than 30 seconds. */
export function Screen({ children, top, pad = true, footer }: { children: ReactNode; /** Above the content, over the whole width. */ top?: ReactNode; pad?: boolean; footer?: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const queries = useQueryClient();
  const [pulling, setPulling] = useState(false);
  useFocusEffect(useCallback(() => void queries.refetchQueries({ type: "active", stale: true }), [queries]));
  const refresh = async () => {
    setPulling(true);
    await queries.refetchQueries({ type: "active" });
    setPulling(false);
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
      <ScrollView
        contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} progressBackgroundColor={colors.card} />}
        contentContainerStyle={{ paddingBottom: 32 + (footer ? 0 : insets.bottom) }}
      >
        {top}
        <View style={{ width: "100%", maxWidth: 640, alignSelf: "center", gap: 24, paddingHorizontal: pad ? 20 : 0, paddingTop: top ? 0 : 16, paddingLeft: (pad ? 20 : 0) + insets.left, paddingRight: (pad ? 20 : 0) + insets.right }}>{children}</View>
      </ScrollView>
      {footer && (
        <View style={{ borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.bar, paddingTop: 12, paddingBottom: 12 + insets.bottom, paddingHorizontal: 20 }}>
          <View style={{ width: "100%", maxWidth: 600, alignSelf: "center" }}>{footer}</View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

export function Card({ children, style, tight }: { children: ReactNode; style?: StyleProp<ViewStyle>; tight?: boolean }) {
  const { colors } = useTheme();
  return <View style={[{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: tight ? 0 : 18, gap: tight ? 0 : 14, overflow: "hidden" }, style]}>{children}</View>;
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 28 }}>
        <Heading style={{ flexShrink: 1 }}>{title}</Heading>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Rows in one card, with a line between them. */
export function List({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children);
  return (
    <Card tight>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={{ height: 1, marginLeft: 18, backgroundColor: colors.border }} />}
          {row}
        </Fragment>
      ))}
    </Card>
  );
}

type RowProps = { left?: ReactNode; title: ReactNode; about?: ReactNode; right?: ReactNode; below?: ReactNode; onPress?: () => void; label?: string; arrow?: boolean; web?: boolean; selected?: boolean; /** Without space around it, inside a card. */ flush?: boolean };
/** One item of a list. The whole row can be pressed. `web` marks that it opens the website. */
export function Row({ left, title, about, right, below, onPress, label, arrow = true, web, selected, flush }: RowProps) {
  const { colors } = useTheme();
  const text = (part: ReactNode, props: TxtProps) => (typeof part === "string" ? <Txt {...props}>{part}</Txt> : part);
  const content = (
    <>
      {left}
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        {text(title, { weight: 500 })}
        {text(about, { size: "sm", color: "muted" })}
        {below}
      </View>
      {right && <View style={{ flexDirection: "row" }}>{right}</View>}
      {web ? <ExternalLink size={17} color={colors.muted} /> : onPress && arrow && <ChevronRight size={18} color={colors.muted} />}
    </>
  );
  const style: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 18, paddingVertical: 13 };
  if (flush) Object.assign(style, { paddingHorizontal: 0, paddingVertical: 0 });
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable
      accessibilityRole={web ? "link" : "button"} accessibilityLabel={label} accessibilityState={selected === undefined ? {} : { selected }} accessibilityHint={web ? "Opens the website in your browser" : undefined}
      onPress={onPress} android_ripple={{ color: colors.accent }} style={({ pressed }) => [style, pressed && { backgroundColor: colors.accent }]}
    >
      {content}
    </Pressable>
  );
}

type Tone = "success" | "warning" | "destructive" | "neutral" | "primary";
export function Badge({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  const { colors } = useTheme();
  const [background, color] = ({
    success: ["successSoft", "success"], warning: ["warningSoft", "warning"], destructive: ["destructiveSoft", "destructive"], neutral: ["accent", "muted"], primary: ["secondary", "onSecondary"],
  } as const)[tone];
  return <View style={{ alignSelf: "flex-start", backgroundColor: colors[background], borderRadius: 99, paddingHorizontal: 9, paddingVertical: 2 }}><Txt size="xs" weight={600} color={color}>{label}</Txt></View>;
}

/** The first letter of a name, for a person or an organization. */
export function Initial({ name, size = 42, round }: { name: string; size?: number; round?: boolean }) {
  const { colors } = useTheme();
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: size, height: size, borderRadius: round ? size / 2 : size * 0.28, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
      <Txt allowFontScaling={false} weight={600} color="onSecondary" style={{ fontSize: size * 0.44, lineHeight: size * 0.62 }}>{[...name.trim()][0]?.toUpperCase()}</Txt>
    </View>
  );
}
export function IconTile({ icon: Icon, size = 42 }: { icon: LucideIcon; size?: number }) {
  const { colors } = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}><Icon size={size * 0.48} color={colors.onSecondary} /></View>;
}

type Kind = "primary" | "outline" | "danger" | "quiet";
type ButtonProps = { label: string; onPress: () => void; kind?: Kind; icon?: LucideIcon; busy?: boolean; disabled?: boolean; selected?: boolean; hint?: string; style?: StyleProp<ViewStyle> };
export function Button({ label, onPress, kind = "primary", icon: Icon, busy, disabled, selected, hint, style }: ButtonProps) {
  const { colors } = useTheme();
  const look = {
    primary: { back: colors.primary, front: "onPrimary", edge: colors.primary },
    outline: { back: colors.card, front: "foreground", edge: colors.input },
    danger: { back: colors.destructiveSoft, front: "destructive", edge: colors.destructive },
    quiet: { back: "transparent", front: "primary", edge: "transparent" },
  }[kind] as { back: string; front: keyof Colors; edge: string };
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled: off, busy, ...(selected === undefined ? {} : { selected }) }}
      disabled={off} onPress={onPress}
      style={({ pressed }) => [{ minHeight: 50, borderRadius: 13, borderWidth: 1, borderColor: look.edge, backgroundColor: look.back, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 18, paddingVertical: 10, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }, style]}
    >
      {busy ? <ActivityIndicator size="small" color={colors[look.front]} /> : Icon && <Icon size={19} color={colors[look.front]} />}
      <Txt weight={600} color={look.front} center style={{ flexShrink: 1 }}>{label}</Txt>
    </Pressable>
  );
}

/** A small action beside a heading. The area that can be pressed is larger than the text. */
export function TextButton({ label, onPress, about }: { label: string; onPress: () => void; about?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={about ? `${label}, ${about}` : label} onPress={onPress} hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <Txt size="sm" weight={600} color="primary">{label}</Txt>
    </Pressable>
  );
}

export function IconButton({ icon: Icon, label, onPress, dot }: { icon: LucideIcon; label: string; onPress: () => void; /** Something is new. */ dot?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.accent : "transparent" })}>
      <Icon size={23} color={colors.foreground} />
      {dot && <View style={{ position: "absolute", top: 10, right: 11, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: colors.stageTop, backgroundColor: colors.destructive }} />}
    </Pressable>
  );
}

/** One of a few choices, all in view. */
export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(o.value)}
            style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", paddingHorizontal: 15, paddingVertical: 8, borderRadius: 22, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.card, opacity: pressed ? 0.75 : 1 })}
          >
            <Txt size="sm" weight={on ? 600 : 500} color={on ? "onPrimary" : "foreground"}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

type FieldProps = Omit<TextInputProps, "style"> & { label: string; hint?: string | undefined; error?: string | undefined };
export function Field({ label, hint, error, multiline, ...input }: FieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt size="sm" weight={600}>{label}</Txt>
      <TextInput
        accessibilityLabel={label} accessibilityHint={error ?? hint} aria-invalid={!!error} placeholderTextColor={colors.muted} selectionColor={colors.primary} multiline={multiline}
        {...input}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={{ fontFamily: font(400), fontSize: 17, color: colors.foreground, backgroundColor: colors.card, borderWidth: focused || error ? 2 : 1, margin: focused || error ? 0 : 1, borderColor: error ? colors.destructive : focused ? colors.primary : colors.input, borderRadius: 12, minHeight: multiline ? 104 : 50, paddingHorizontal: 14, paddingVertical: 11, textAlignVertical: multiline ? "top" : "center", ...(Platform.OS === "web" ? ({ outlineWidth: 0 } as TextStyle) : {}) }}
      />
      {error ? <Txt size="sm" color="destructive" accessibilityLiveRegion="polite">{error}</Txt> : hint ? <Txt size="sm" color="muted">{hint}</Txt> : null}
    </View>
  );
}

/** From the bottom of the screen. The Android back button closes it. */
export function Sheet({ title, about, onClose, children }: { title: string; about?: string; onClose: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const over = useOver();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior="padding">
        <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.scrim }} />
        <View accessibilityViewIsModal style={{ maxHeight: "88%", width: "100%", maxWidth: 640, alignSelf: "center", backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, alignSelf: "center", marginTop: 10 }} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 22, paddingBottom: 22 + insets.bottom, gap: 18 }}>
            <View style={{ gap: 4 }}>
              <Heading size="xl">{title}</Heading>
              {about && <Txt color="muted">{about}</Txt>}
            </View>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      {over}
    </Modal>
  );
}

export function Notice({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  const { colors } = useTheme();
  const [back, front] = ({ success: ["successSoft", "success"], warning: ["warningSoft", "warning"], destructive: ["destructiveSoft", "destructive"], neutral: ["accent", "foreground"], primary: ["secondary", "onSecondary"] } as const)[tone];
  return <View accessibilityLiveRegion="polite" style={{ backgroundColor: colors[back], borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, gap: 4 }}>{typeof children === "string" ? <Txt size="sm" weight={500} color={front}>{children}</Txt> : children}</View>;
}
export const Failure = ({ error }: { error: unknown }) => (error ? <View accessibilityRole="alert"><Notice tone="destructive">{messageOf(error)}</Notice></View> : null);
export const fieldError = (error: unknown, name: string) => (error instanceof ApiFailure ? error.fields[name]?.[0] : undefined);

/** A quiet shape where text will be. */
export function Loading({ rows = 3 }: { rows?: number }) {
  const { colors } = useTheme();
  const [glow] = useState(() => new Animated.Value(0.45));
  useEffect(() => {
    const beat = Animated.loop(Animated.sequence([Animated.timing(glow, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(glow, { toValue: 0.45, duration: 700, useNativeDriver: true })]));
    beat.start();
    return () => beat.stop();
  }, [glow]);
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }}>
      <Card>
        {Array.from({ length: rows }, (_, i) => (
          <Animated.View key={i} style={{ opacity: glow, flexDirection: "row", gap: 14, alignItems: "center", paddingVertical: 4 }}>
            <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.accent }} />
            <View style={{ flex: 1, gap: 8 }}>
              <View style={{ height: 13, borderRadius: 7, width: i % 2 ? "55%" : "70%", backgroundColor: colors.accent }} />
              <View style={{ height: 11, borderRadius: 6, width: "38%", backgroundColor: colors.accent }} />
            </View>
          </Animated.View>
        ))}
      </Card>
    </View>
  );
}

export function Empty({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: 32, paddingHorizontal: 26, gap: 10 }}>
      {Icon && <IconTile icon={Icon} size={54} />}
      <Txt weight={600} size="lg" center>{title}</Txt>
      {children && <Txt color="muted" center>{children}</Txt>}
      {action && <View style={{ alignSelf: "stretch", paddingTop: 8 }}>{action}</View>}
    </Card>
  );
}

function LoadFailure({ query }: { query: Pick<UseQueryResult, "error" | "refetch" | "isFetching"> }) {
  const offline = codeOf(query.error) === "UNREACHABLE";
  return (
    <Empty {...(offline ? { icon: CloudOff } : {})} title={offline ? "You seem to be offline" : "This did not load"} action={<Button label="Try again" kind="outline" busy={query.isFetching} onPress={() => void query.refetch()} />}>
      {offline ? "The server can't be reached. Check your connection." : messageOf(query.error)}
    </Empty>
  );
}

type Loadable<T> = Pick<UseQueryResult<T>, "data" | "error" | "isFetching" | "dataUpdatedAt" | "refetch">;
/** Loading, failure, empty list or content. What was loaded earlier stays in view without a connection, and says so. */
export function Loaded<T>({ query, empty, rows, children }: { query: Loadable<T>; empty?: ReactNode; rows?: number; children: (data: T) => ReactNode }) {
  if (query.data === undefined) return query.error ? <LoadFailure query={query} /> : <Loading {...(rows ? { rows } : {})} />;
  return (
    <>
      {query.error && <Notice tone="warning">{`${codeOf(query.error) === "UNREACHABLE" ? "The server can't be reached." : messageOf(query.error)} This is from ${formatMoment(new Date(query.dataUpdatedAt).toISOString())}.`}</Notice>}
      {empty !== undefined && Array.isArray(query.data) && query.data.length === 0 ? empty : children(query.data)}
    </>
  );
}
/** The pages loaded so far, and a button for the next one. */
export function Pages<T>({ query, empty, children }: { query: UseInfiniteQueryResult<T[]>; empty: ReactNode; children: (items: T[]) => ReactNode }) {
  return (
    <>
      <Loaded query={query} empty={empty}>{children}</Loaded>
      {query.hasNextPage && <Button label="Load more" kind="outline" busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />}
    </>
  );
}

/** Label and value, for details. */
export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <View style={{ gap: 12 }}>
      {items.map(([label, value]) => (
        <View key={label} style={{ flexDirection: "row", gap: 14 }}>
          <Txt size="sm" color="muted" style={{ width: 104, paddingTop: 1 }}>{label}</Txt>
          <View style={{ flex: 1 }}>{typeof value === "string" ? <Txt>{value}</Txt> : value}</View>
        </View>
      ))}
    </View>
  );
}

export function Meter({ part, whole }: { part: string; whole: string }) {
  const { colors } = useTheme();
  return <View aria-hidden style={{ height: 6, borderRadius: 3, backgroundColor: colors.secondary, overflow: "hidden" }}><View style={{ height: 6, borderRadius: 3, backgroundColor: colors.primary, width: `${fraction(part, whole) * 100}%` }} /></View>;
}

/** Opens a page of the website in the phone's browser. What the app can't do is done there. */
export const openWebsite = (path: string) => void WebBrowser.openBrowserAsync(`${ORIGIN}${path}`);
export const WebRow = ({ title, about, path, left }: { title: string; about?: string; path: string; left?: ReactNode }) => <Row title={title} {...(about ? { about } : {})} {...(left ? { left } : {})} web onPress={() => openWebsite(path)} />;

/** Runs one action at a time and keeps its error. */
export function useAction<A extends unknown[]>(run: (...args: A) => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const running = useRef(false);
  const start = async (...args: A) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await run(...args);
    } catch (thrown) {
      if (mounted.current) setError(thrown);
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return { busy, error, start: (...args: A) => void start(...args) };
}
