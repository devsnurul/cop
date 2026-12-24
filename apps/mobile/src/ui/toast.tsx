import { CircleCheck } from "./icons";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Txt } from "./kit";
import { useTheme } from "./theme";

const ToastContext = createContext<(text: string) => void>(() => undefined);
/** A short message that something worked. */
export const useToast = () => use(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [shown] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((next: string) => {
    setText(next);
    AccessibilityInfo.announceForAccessibility(next);
    clearTimeout(timer.current);
    Animated.timing(shown, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    timer.current = setTimeout(() => Animated.timing(shown, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setText("")), 3500);
  }, [shown]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext value={show}>
      {children}
      {text !== "" && (
        <Animated.View pointerEvents="none" style={{ position: "absolute", left: 20, right: 20, bottom: insets.bottom + 84, alignItems: "center", opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
          <Animated.View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.foreground, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, maxWidth: 520 }}>
            <CircleCheck size={19} color={colors.background} />
            <Txt weight={500} color="background" style={{ flexShrink: 1 }}>{text}</Txt>
          </Animated.View>
        </Animated.View>
      )}
    </ToastContext>
  );
}
