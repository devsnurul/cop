import { useNavigation, type NavigationProp, type NavigatorScreenParams, type RouteProp } from "@react-navigation/native";
import type { TabName } from "./lib/access";

export type Tabs = Record<TabName, undefined>;
export type Screens = {
  Main: NavigatorScreenParams<Tabs> | undefined;
  Organizations: undefined;
  Approval: { id: string; status: "pending" | "approved" | "rejected" | "cancelled" };
  Fund: { id: string; name: string };
  ReportPayment: { poolId: string; commitmentId?: string };
  Event: { id: string };
  Person: { id: string; name: string };
  Notifications: undefined;
  NotificationChoices: undefined;
  Account: undefined;
};
export const useGo = () => useNavigation<NavigationProp<Screens>>();
export type RouteOf<Name extends keyof Screens> = { route: RouteProp<Screens, Name> };
