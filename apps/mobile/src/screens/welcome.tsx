import { HandCoins, CalendarDays, CircleCheckBig } from "../ui/icons";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "../lib/session";
import { Mark, StageLight } from "../ui/brand";
import { Button, Failure, IconTile, Notice, openWebsite, TextButton, Txt, useAction } from "../ui/kit";
import { useTheme } from "../ui/theme";

const POINTS = [
  { icon: HandCoins, text: "See what you own, what you paid and what you still owe" },
  { icon: CircleCheckBig, text: "Approve a request with everything about it in front of you" },
  { icon: CalendarDays, text: "Say if you come to the next practice, match or meeting" },
];

export function Welcome() {
  const { signIn, ended } = useSession();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const start = useAction(signIn);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StageLight />
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24, paddingHorizontal: 26, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ gap: 26, flexGrow: 1 }}>
          <Mark size={76} join />
          <View style={{ gap: 12 }}>
            <Txt accessibilityRole="header" weight={600} style={{ fontSize: 43, lineHeight: 47, letterSpacing: -1.3 }}>Pool money together. Know who owns what.</Txt>
            <Txt size="lg" color="stageMuted">Joint Venture is one shared record for investment groups, clubs and associations.</Txt>
          </View>
          <View style={{ gap: 14, paddingTop: 6 }}>
            {POINTS.map(({ icon, text }) => (
              <View key={text} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}><IconTile icon={icon} size={40} /><Txt style={{ flex: 1 }}>{text}</Txt></View>
            ))}
          </View>
        </View>
        <View style={{ gap: 14, paddingTop: 34 }}>
          {ended && !start.error && <Notice>Your sign-in has ended. Sign in again to continue.</Notice>}
          <Failure error={start.error} />
          <Button label="Sign in" busy={start.busy} onPress={start.start} />
          <Txt size="sm" color="stageMuted" center>Your browser opens to sign you in, then you come back here. Use the same account as on the website.</Txt>
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 28 }}>
            <TextButton label="About" onPress={() => openWebsite("/")} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
