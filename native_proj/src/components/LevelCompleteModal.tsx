import { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, {
  Defs,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import type { ArrowTile, Difficulty } from '../types/game';
import {
  BOARD_PAD,
  BOARD_VIEWBOX,
  buildArrowGeometry,
} from '../utils/arrowGeometry';
import { ConfettiBurst } from './ConfettiBurst';

interface LevelCompleteModalProps {
  visible: boolean;
  isAdShowing?: boolean;
  level: number;
  lives: number;
  totalArrows: number;
  gridSize: number;
  difficulty: Difficulty;
  solvedArrows: ArrowTile[];
  confettiKey: number;
  onNextLevel: () => void;
  onBackHome: () => void;
}

const RAY_COUNT = 14;
const RAY_CENTER_X = 200;
const RAY_CENTER_Y = 390;
const RAY_RADIUS = 580;

const SUNBURST_WEDGES: string[] = Array.from({ length: RAY_COUNT }).map(
  (_, idx) => {
    const step = (Math.PI * 2) / RAY_COUNT;
    const halfBeam = step * 0.25;
    const centerAngle = idx * step - Math.PI / 2;
    const a1 = centerAngle - halfBeam;
    const a2 = centerAngle + halfBeam;
    const x1 = (RAY_CENTER_X + Math.cos(a1) * RAY_RADIUS).toFixed(1);
    const y1 = (RAY_CENTER_Y + Math.sin(a1) * RAY_RADIUS).toFixed(1);
    const x2 = (RAY_CENTER_X + Math.cos(a2) * RAY_RADIUS).toFixed(1);
    const y2 = (RAY_CENTER_Y + Math.sin(a2) * RAY_RADIUS).toFixed(1);
    return `${RAY_CENTER_X},${RAY_CENTER_Y} ${x1},${y1} ${x2},${y2}`;
  }
);

const BACKDROP_CONFETTI = [
  { x: 42, y: 78, w: 13, h: 7, r: -24, color: '#FDE047' },
  { x: 106, y: 48, w: 11, h: 6, r: 32, color: '#F472B6' },
  { x: 284, y: 54, w: 13, h: 7, r: -40, color: '#86EFAC' },
  { x: 350, y: 102, w: 12, h: 6, r: 18, color: '#A5F3FC' },
  { x: 32, y: 186, w: 11, h: 6, r: 48, color: '#C4B5FD' },
  { x: 362, y: 204, w: 13, h: 7, r: -15, color: '#F472B6' },
  { x: 56, y: 274, w: 12, h: 6, r: -32, color: '#67E8F9' },
  { x: 334, y: 288, w: 13, h: 7, r: 26, color: '#FDE047' },
  { x: 40, y: 576, w: 12, h: 7, r: 22, color: '#86EFAC' },
  { x: 348, y: 562, w: 13, h: 7, r: -28, color: '#F9A8D4' },
  { x: 82, y: 692, w: 11, h: 6, r: -18, color: '#FDE047' },
  { x: 318, y: 706, w: 12, h: 7, r: 36, color: '#67E8F9' },
];

/**
 * Full-screen Blue Sunburst Victory Screen matching classic Arrow Escape:
 * - Radiant blue sunburst backdrop with festive confetti
 * - Clean bold "Level Completed!" heading (without "Train Your Brain")
 * - White rounded square card displaying the exact solved puzzle vector silhouette
 * - White pill "New Game" primary CTA + "Main" secondary action
 */
export function LevelCompleteModal({
  visible,
  isAdShowing = false,
  gridSize,
  solvedArrows,
  confettiKey,
  onNextLevel,
  onBackHome,
}: LevelCompleteModalProps) {
  const cardScale = useRef(new Animated.Value(0.88)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      cardScale.setValue(0.88);
      cardOpacity.setValue(0);
      return;
    }

    Animated.parallel([
      Animated.spring(cardScale, {
        toValue: 1,
        friction: 7,
        tension: 65,
        useNativeDriver: true,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, cardOpacity, cardScale]);

  const puzzlePaths = useMemo(() => {
    if (!visible || solvedArrows.length === 0) {
      return { stemD: '', headD: '', strokeWidth: 3.5, headStrokeWidth: 1 };
    }

    const cellStep = (BOARD_VIEWBOX - BOARD_PAD * 2) / Math.max(1, gridSize);
    const strokeWidth = Math.min(5.2, Math.max(1.85, cellStep * 0.155));
    const arrowTipScale = Math.min(1.24, Math.max(0.36, cellStep / 30));
    const headStrokeWidth = Math.max(0.55, 1.15 * arrowTipScale);

    const stems: string[] = [];
    const heads: string[] = [];

    for (let i = 0; i < solvedArrows.length; i++) {
      const a = solvedArrows[i];
      const geom = buildArrowGeometry(a.cells, a.dir, cellStep, arrowTipScale);
      stems.push(geom.restD);
      heads.push(geom.restHeadD);
    }

    return {
      stemD: stems.join(' '),
      headD: heads.join(' '),
      strokeWidth,
      headStrokeWidth,
    };
  }, [visible, gridSize, solvedArrows]);

  const { width, height } = Dimensions.get('window');
  const cardSize = Math.round(
    Math.max(206, Math.min(254, width * 0.66, height * 0.34))
  );

  return (
    <Modal
      visible={visible && !isAdShowing}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isAdShowing) {
          onBackHome();
        }
      }}
    >
      <View style={styles.overlay}>
        {/* Full-screen Blue Sunburst Rays & Confetti Backdrop */}
        <Svg
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          viewBox="0 0 400 800"
          preserveAspectRatio="xMidYMid slice"
        >
          <Defs>
            <RadialGradient
              id="sunburstBg"
              cx="50%"
              cy="49%"
              rx="70%"
              ry="58%"
            >
              <Stop offset="0%" stopColor="#3EB9FF" />
              <Stop offset="52%" stopColor="#0A84FF" />
              <Stop offset="100%" stopColor="#0066E0" />
            </RadialGradient>
          </Defs>

          <Rect x={0} y={0} width={400} height={800} fill="url(#sunburstBg)" />

          {SUNBURST_WEDGES.map((points, idx) => (
            <Polygon
              key={idx}
              points={points}
              fill="#FFFFFF"
              fillOpacity={0.12}
            />
          ))}

          {BACKDROP_CONFETTI.map((c, idx) => (
            <Rect
              key={idx}
              x={c.x}
              y={c.y}
              width={c.w}
              height={c.h}
              rx={1.5}
              fill={c.color}
              fillOpacity={0.9}
              transform={`rotate(${c.r} ${c.x + c.w / 2} ${c.y + c.h / 2})`}
            />
          ))}
        </Svg>

        <SafeAreaView style={styles.safeWrap} edges={['top', 'bottom']}>
          <Animated.View
            style={[
              styles.content,
              {
                opacity: cardOpacity,
                transform: [{ scale: cardScale }],
              },
            ]}
          >
            <Text style={styles.headline}>Level Completed!</Text>

            {/* White Square Card with Exact Solved Puzzle */}
            <View
              style={[
                styles.puzzleCard,
                { width: cardSize, height: cardSize },
              ]}
            >
              <Svg
                width="100%"
                height="100%"
                viewBox={`0 0 ${BOARD_VIEWBOX} ${BOARD_VIEWBOX}`}
              >
                {puzzlePaths.stemD.length > 0 && (
                  <Path
                    d={puzzlePaths.stemD}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth={puzzlePaths.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {puzzlePaths.headD.length > 0 && (
                  <Path
                    d={puzzlePaths.headD}
                    fill="#0F172A"
                    stroke="#0F172A"
                    strokeWidth={puzzlePaths.headStrokeWidth}
                    strokeLinejoin="round"
                  />
                )}
              </Svg>
            </View>

            {/* Bottom Actions */}
            <View style={styles.actionsWrap}>
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={onNextLevel}
                style={styles.newGameBtn}
              >
                <Text style={styles.newGameBtnText}>New Game</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onBackHome}
                style={styles.mainBtn}
              >
                <Text style={styles.mainBtnText}>Main</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </SafeAreaView>

        <ConfettiBurst triggerKey={confettiKey} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#0A84FF',
    overflow: 'hidden',
  },
  safeWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  content: {
    width: '100%',
    maxWidth: 316,
    alignItems: 'center',
  },
  headline: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 0.3,
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 42, 115, 0.28)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 8,
  },
  puzzleCard: {
    marginTop: 24,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00246B',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.34,
    shadowRadius: 28,
    elevation: 12,
  },
  actionsWrap: {
    marginTop: 34,
    width: '100%',
    alignItems: 'center',
  },
  newGameBtn: {
    height: 56,
    width: '100%',
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    shadowColor: '#00246B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  newGameBtnText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.2,
    color: '#0A84FF',
  },
  mainBtn: {
    marginTop: 14,
    height: 40,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainBtnText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
