import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "./icons";
import type { LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { addDays, addMonths, formatDay, formatWeekday, monthTitle } from "../lib/dates";
import { matches } from "../lib/search";
import { Button, Field, font, IconButton, List, Row, Sheet, Txt } from "./kit";
import { useTheme } from "./theme";

/** Looks like a field, and opens a sheet to choose from. */
function Opener({ label, text, icon: Icon, error, onPress }: { label: string; text: string; icon: LucideIcon; error?: string | undefined; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt size="sm" weight={600}>{label}</Txt>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${text}`} accessibilityHint="Opens a list to choose from" onPress={onPress}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, borderRadius: 12, borderWidth: 1, margin: 1, borderColor: error ? colors.destructive : colors.input, backgroundColor: pressed ? colors.accent : colors.card, paddingHorizontal: 14, paddingVertical: 10 })}
      >
        <Txt style={{ flex: 1 }}>{text}</Txt>
        <Icon size={19} color={colors.muted} />
      </Pressable>
      {error && <Txt size="sm" color="destructive">{error}</Txt>}
    </View>
  );
}

type Option = { value: string; label: string; about?: string };
export function PickField({ label, value, options, onChange, error }: { label: string; value: string; options: Option[]; onChange: (value: string) => void; error?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { colors } = useTheme();
  const found = options.filter((o) => matches(o.label, text));
  // shortcut: at most 50 are drawn, so a long list needs the search box. Use a FlatList when people ask to scroll through all.
  const shown = found.slice(0, 50);
  return (
    <>
      <Opener label={label} text={options.find((o) => o.value === value)?.label ?? "Choose"} icon={ChevronDown} error={error} onPress={() => setOpen(true)} />
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          {options.length > 8 && <Field label="Search" value={text} onChangeText={setText} autoCorrect={false} />}
          {shown.length === 0 && <Txt color="muted">Nothing matches.</Txt>}
          <List>
            {shown.map((o) => (
              <Row
                key={o.value} title={o.label} {...(o.about ? { about: o.about } : {})} arrow={false} selected={o.value === value} right={o.value === value ? <Check size={20} color={colors.primary} /> : undefined}
                onPress={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              />
            ))}
          </List>
          {found.length > shown.length && <Txt size="sm" color="muted">{found.length - shown.length} more. Search to find them.</Txt>}
        </Sheet>
      )}
    </>
  );
}

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** A day that is not after `max`. */
export function DateField({ label, value, max, onChange }: { label: string; value: string; max: string; onChange: (day: string) => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(`${value.slice(0, 8)}01`);
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const length = Number(addDays(addMonths(first, 1), -1).slice(8));
  const cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length }, (_, i) => addDays(first, i))];
  const next = addMonths(first, 1);
  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
  };
  return (
    <>
      <Opener label={label} text={value === max ? `Today, ${formatDay(value)}` : formatDay(value)} icon={CalendarDays} onPress={() => setOpen(true)} />
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <IconButton icon={ChevronLeft} label="Month before" onPress={() => setFirst(addMonths(first, -1))} />
            <Txt weight={600} size="lg">{monthTitle(first)}</Txt>
            {next <= max ? <IconButton icon={ChevronRight} label="Next month" onPress={() => setFirst(next)} /> : <View style={{ width: 46 }} />}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {WEEK.map((d) => <View key={d} style={{ width: `${100 / 7}%`, alignItems: "center", paddingBottom: 6 }}><Txt size="xs" color="muted" maxFontSizeMultiplier={1.3}>{d}</Txt></View>)}
            {cells.map((day, i) => {
              const [on, off] = [day === value, day === null || day > max];
              return (
                <View key={day ?? `empty-${i}`} style={{ width: `${100 / 7}%`, alignItems: "center" }}>
                  {day && (
                    <Pressable
                      accessibilityRole="button" accessibilityLabel={formatWeekday(day)} accessibilityState={{ selected: on, disabled: off }} disabled={off} onPress={() => pick(day)}
                      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.primary : pressed ? colors.accent : "transparent" })}
                    >
                      <Txt weight={on ? 600 : 400} color={on ? "onPrimary" : "foreground"} maxFontSizeMultiplier={1.4} style={{ fontVariant: ["tabular-nums"], opacity: off ? 0.35 : 1 }}>{Number(day.slice(8))}</Txt>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
          <Button label="Today" kind="outline" onPress={() => pick(max)} />
        </Sheet>
      )}
    </>
  );
}

export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingLeft: 14 }}>
      <Search size={19} color={colors.muted} />
      <TextInput
        accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.muted} value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="search" selectionColor={colors.primary}
        style={{ flex: 1, minHeight: 48, paddingRight: 14, outlineWidth: 0, fontFamily: font(400), fontSize: 17, color: colors.foreground }}
      />
    </View>
  );
}
