import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useTheme } from "./theme";

const LEFT = "M9 3h2.5v10L20 9.5v13L11.5 19v10H9a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6Z";
const RIGHT = "M13.5 3H23a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-9.500v-7.020L22 25.480V6.520L13.500 10.020Z";

/** A dovetail joint: two separate pieces that hold each other as one. `join` slides them together once. */
export function Mark({ size = 28, join }: { size?: number; join?: boolean }) {
  const { colors } = useTheme();
  const [apart] = useState(() => new Animated.Value(join ? 1 : 0));
  useEffect(() => {
    if (!join) return;
    let stopped = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (stopped) return;
      if (still) apart.setValue(0);
      else Animated.timing(apart, { toValue: 0, duration: 750, delay: 250, easing: Easing.bezier(0.3, 0.7, 0.2, 1), useNativeDriver: true }).start();
    });
    return () => {
      stopped = true;
    };
  }, [apart, join]);
  const box = `2 2 28 28`;
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={box}><Path d={LEFT} fill={colors.primary} /></Svg>
      <Animated.View style={{ position: "absolute", opacity: 0.6, transform: [{ translateX: apart.interpolate({ inputRange: [0, 1], outputRange: [0, size * 0.42] }) }] }}>
        <Svg width={size} height={size} viewBox={box}><Path d={RIGHT} fill={colors.primary} /></Svg>
      </Animated.View>
    </View>
  );
}

/** The green light at the top of the first screens, as on the website. */
export function StageLight() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" aria-hidden style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="stage" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.stageTop} />
            <Stop offset="1" stopColor={colors.stage} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#stage)" />
      </Svg>
    </View>
  );
}
