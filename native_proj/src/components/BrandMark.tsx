import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

interface BrandMarkProps {
  size?: number;
  showShadow?: boolean;
}

/**
 * Official Arrow Escape vector brand mark (React Native SVG) matching the Web
 * Home Screen, Splash Screen, Favicon, and Native launcher icon assets.
 */
export function BrandMark({ size = 152, showShadow = true }: BrandMarkProps) {
  const inset = size * (24 / 512);
  const tileSize = size * (464 / 512);
  const tileRadius = size * (116 / 512);

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {showShadow && (
        <View
          pointerEvents="none"
          style={[
            styles.shadowPlate,
            {
              top: inset,
              left: inset,
              width: tileSize,
              height: tileSize,
              borderRadius: tileRadius,
            },
          ]}
        />
      )}
      <Svg width={size} height={size} viewBox="0 0 512 512" fill="none">
        <Defs>
          <LinearGradient id="ae-mark-bg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#38A8FF" />
            <Stop offset="52%" stopColor="#2589FF" />
            <Stop offset="100%" stopColor="#195EEB" />
          </LinearGradient>
          <RadialGradient id="ae-mark-glow" cx="22%" cy="16%" r="72%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </RadialGradient>
          <LinearGradient id="ae-mark-mint" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor="#34DA9E" />
            <Stop offset="100%" stopColor="#6EEEC0" />
          </LinearGradient>
        </Defs>

        {/* Radiant rounded-square app tile */}
        <Rect x={24} y={24} width={464} height={464} rx={116} fill="url(#ae-mark-bg)" />
        <Rect x={24} y={24} width={464} height={464} rx={116} fill="url(#ae-mark-glow)" />

        {/* Single crisp grid dot accent */}
        <Circle cx={348} cy={256} r={11.5} fill="#FFFFFF" opacity={0.34} />

        {/* Soft contact shadow under arrows */}
        <G transform="translate(-12, 12)" opacity={0.16}>
          <Path
            d="M 254 256 L 254 312 A 50 50 0 0 0 304 362 L 340 362"
            stroke="#0F172A"
            strokeWidth={46}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 408 362 L 312 300 L 334 362 L 312 424 Z"
            fill="#0F172A"
            stroke="#0F172A"
            strokeWidth={11}
            strokeLinejoin="round"
          />
          <Path
            d="M 148 366 L 148 196 A 50 50 0 0 1 198 146 L 340 146"
            stroke="#0F172A"
            strokeWidth={46}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 408 146 L 312 84 L 334 146 L 312 208 Z"
            fill="#0F172A"
            stroke="#0F172A"
            strokeWidth={11}
            strokeLinejoin="round"
          />
        </G>

        {/* Interlocking escaping arrows (optically centered) */}
        <G transform="translate(-12, 2)">
          <Path
            d="M 254 256 L 254 312 A 50 50 0 0 0 304 362 L 340 362"
            stroke="url(#ae-mark-mint)"
            strokeWidth={46}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 408 362 L 312 300 L 334 362 L 312 424 Z"
            fill="url(#ae-mark-mint)"
            stroke="url(#ae-mark-mint)"
            strokeWidth={11}
            strokeLinejoin="round"
          />

          <Path
            d="M 148 366 L 148 196 A 50 50 0 0 1 198 146 L 340 146"
            stroke="#FFFFFF"
            strokeWidth={46}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 408 146 L 312 84 L 334 146 L 312 208 Z"
            fill="#FFFFFF"
            stroke="#FFFFFF"
            strokeWidth={11}
            strokeLinejoin="round"
          />
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadowPlate: {
    position: 'absolute',
    backgroundColor: '#2589FF',
    shadowColor: '#1D5EFF',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 10,
  },
});
