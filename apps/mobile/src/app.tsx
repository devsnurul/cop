import { CalendarDays, CircleCheckBig, House, UsersRound, Wallet } from "./ui/icons";
import { AnekBangla_400Regular } from "@expo-google-fonts/anek-bangla/400Regular";
import { AnekBangla_500Medium } from "@expo-google-fonts/anek-bangla/500Medium";
import { AnekBangla_600SemiBold } from "@expo-google-fonts/anek-bangla/600SemiBold";
import { AnekBangla_700Bold } from "@expo-google-fonts/anek-bangla/700Bold";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { approvalListSchema } from "@cop/contracts";
import type { LucideIcon } from "lucide-react-native";
import { Component, useEffect, useMemo, type ComponentType, type ReactNode } from "react";
import { View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { tabsFor, type TabName } from "./lib/access";
import { codeOf } from "./lib/api";
import { OrganizationsProvider, useOrganization, useOrganizations, useOrgQuery } from "./lib/organization";
import { SessionProvider, useMe, useSession } from "./lib/session";
import type { Screens, Tabs } from "./navigation";
import { Account } from "./screens/account";
import { Approval, Approvals } from "./screens/approvals";
import { Event, Events } from "./screens/events";
import { Home, TopBar } from "./screens/home";
import { Fund, Money, ReportPayment } from "./screens/money";
import { NotificationChoices, Notifications } from "./screens/notifications";
import { Join, NoOrganization, Organizations } from "./screens/organizations";
import { People, Person } from "./screens/people";
import { Welcome } from "./screens/welcome";
import { StageLight } from "./ui/brand";
import { Button, Empty, font, Loaded, Loading, openWebsite, Screen, Txt } from "./ui/kit";
import { ThemeProvider, useTheme } from "./ui/theme";
import { ToastProvider } from "./ui/toast";

void SplashScreen.preventAutoHideAsync();

export function App() {
  const [ready, failed] = useFonts({ "Anek-400": AnekBangla_400Regular, "Anek-500": AnekBangla_500Medium, "Anek-600": AnekBangla_600SemiBold, "Anek-700": AnekBangla_700Bold });
  // Without its font the app still works, in the phone's own letters.
  if (!ready && !failed) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Crash>
          <SessionProvider><Gate /></SessionProvider>
        </Crash>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** A mistake in the app shows a way on, instead of closing it. */
class Crash extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    return this.state.broken ? <Broken again={() => this.setState({ broken: false })} /> : this.props.children;
  }
}
function Broken({ again }: { again: () => void }) {
  const { colors } = useTheme();
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: colors.background }}>
      <Txt size="xl" weight={600} accessibilityRole="header">Something went wrong in the app</Txt>
      <Txt color="muted">Your records are safe. Nothing is changed unless the app told you so.</Txt>
      <Button label="Start again" onPress={again} />
      <Button label="Open the website" kind="outline" onPress={() => openWebsite("/organizations")} />
    </View>
  );
}

function Gate() {
  const { state } = useSession();
  const { colors, dark } = useTheme();
  const theme = useMemo(
    () => ({ ...DefaultTheme, dark, colors: { primary: colors.primary, background: colors.background, card: colors.bar, text: colors.foreground, border: colors.border, notification: colors.destructive } }),
    [colors, dark],
  );
  useEffect(() => {
    if (state !== "loading") void SplashScreen.hideAsync();
  }, [state]);
  if (state === "loading") return null;
  return (
    <ToastProvider>
      <StatusBar style={dark ? "light" : "dark"} />
      {state === "out" ? <Welcome /> : <OrganizationsProvider><NavigationContainer theme={theme}><Pages /></NavigationContainer></OrganizationsProvider>}
    </ToastProvider>
  );
}

const Stack = createNativeStackNavigator<Screens>();
function Pages() {
  const { colors } = useTheme();
  return (
    <Stack.Navigator screenOptions={{ headerTintColor: colors.primary, headerTitleStyle: { fontFamily: font(600), fontSize: 19, color: colors.foreground }, headerBackButtonDisplayMode: "minimal", headerShadowVisible: false, headerStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="Main" component={Main} options={{ headerShown: false }} />
      <Stack.Screen name="Organizations" component={Organizations} options={{ title: "My organizations" }} />
      <Stack.Screen name="Approval" component={Approval} options={{ title: "Request" }} />
      <Stack.Screen name="Fund" component={Fund} options={({ route }) => ({ title: route.params.name })} />
      <Stack.Screen name="ReportPayment" component={ReportPayment} options={{ title: "Report money paid in" }} />
      <Stack.Screen name="Event" component={Event} options={{ title: "Event" }} />
      <Stack.Screen name="Person" component={Person} options={({ route }) => ({ title: route.params.name })} />
      <Stack.Screen name="Notifications" component={Notifications} />
      <Stack.Screen name="NotificationChoices" component={NotificationChoices} options={{ title: "Email and SMS" }} />
      <Stack.Screen name="Account" component={Account} options={{ title: "My account" }} />
    </Stack.Navigator>
  );
}

const Tab = createBottomTabNavigator<Tabs>();
const SCREENS: Record<TabName, { component: ComponentType; icon: LucideIcon }> = {
  Home: { component: Home, icon: House }, Approvals: { component: Approvals, icon: CircleCheckBig }, Money: { component: Money, icon: Wallet }, Events: { component: Events, icon: CalendarDays }, People: { component: People, icon: UsersRound },
};

/** Waits for the organization. Everything after it can count on having one. */
function Main() {
  const { list, chosen, load } = useOrganizations();
  if (list.data?.length === 0) return <Framed><NoOrganization /><Join /></Framed>;
  if (load.data) return <OrganizationTabs key={load.data.organization.id} />;
  if (list.error) return <Framed><Loaded query={list}>{() => null}</Loaded></Framed>;
  if (load.error) return <Framed><NoAccess name={chosen?.name ?? ""} /></Framed>;
  return <Framed><Loading /></Framed>;
}

/** With the bar to change the organization, so nobody gets stuck in one that does not open. */
function Framed({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <Screen top={<View style={{ marginBottom: 20 }}><StageLight /><View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 14 }}><TopBar /></View></View>}>{children}</Screen>;
}

function NoAccess({ name }: { name: string }) {
  const { load } = useOrganizations();
  const code = codeOf(load.error);
  if (code === "MFA_SETUP_REQUIRED") return <Empty title="Turn on 2FA to continue" action={<View style={{ gap: 10 }}><Button label="Set up 2FA on the website" onPress={() => openWebsite("/security")} /><Button label="It is on, try again" kind="outline" busy={load.isFetching} onPress={() => void load.refetch()} /></View>}>{name} asks every member to use two-factor authentication. It takes about two minutes. Then come back here and enter a code.</Empty>;
  if (code === "ORGANIZATION_SUSPENDED") return <Empty title="This organization is suspended">Nobody can open it until it is activated again. Nothing was deleted.</Empty>;
  if (code === "NOT_FOUND") return <Empty title="Not found">This organization doesn&apos;t exist, or you are not an active member of it.</Empty>;
  return <Loaded query={load}>{() => null}</Loaded>;
}

function OrganizationTabs() {
  const { parts } = useOrganization();
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const me = useMe().data?.id;
  const waiting = (useOrgQuery("/approvals?status=pending", approvalListSchema).data ?? []).filter((r) => r.createdBy !== me).length;
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarHideOnKeyboard: true,
        // Its height is fixed, so its words do not grow with the phone's text size. A screen reader reads them.
        tabBarAllowFontScaling: false, tabBarLabelStyle: { fontFamily: font(600), fontSize: 12.5, lineHeight: 18 }, tabBarStyle: { height: 64 + bottom, paddingTop: 5, backgroundColor: colors.bar, borderTopColor: colors.border },
        headerTitleAlign: "left", headerTitleContainerStyle: { marginHorizontal: 20 }, headerTitleStyle: { fontFamily: font(600), fontSize: 27, letterSpacing: -0.5, color: colors.foreground }, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background },
      }}
    >
      {tabsFor(parts).map(({ name, label }) => {
        const { component, icon: Icon } = SCREENS[name];
        return (
          <Tab.Screen
            key={name} name={name} component={component}
            options={{
              title: label, headerShown: name !== "Home", tabBarIcon: ({ color, focused }) => <Icon size={23} color={color} strokeWidth={focused ? 2.4 : 1.9} />,
              ...(name === "Approvals" && waiting > 0 ? { tabBarBadge: waiting, tabBarBadgeStyle: { backgroundColor: colors.primary, color: colors.onPrimary, fontFamily: font(600), fontSize: 12 }, tabBarAccessibilityLabel: `Approvals, ${waiting} waiting for you` } : {}),
            }}
          />
        );
      })}
    </Tab.Navigator>
  );
}
