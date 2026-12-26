import { useCatalog } from '@/components/CategoryEditor';
import { useDesktopShell } from '@/components/DesktopShell';
import { useDraft } from '@/components/DraftMemory';
import { useFixedCostPlans } from '@/components/useFixedCosts';
import { EMPTY_FIXED_COSTS,fixedCostRows,walletCashWithReserves } from '@/domain/fixedCosts';
import { HomeSheet, type Details } from '@/components/HomeSheet';
import { resolveWalletCardConfig, usePreferences } from '@/components/Preferences';
import { WalletRail } from '@/components/WalletRail';
import { evaluatePost } from '@/domain/calculator';
import { KeypadTapGate, usesImmediateTouch } from '@/domain/keypadTap';
import { localDay } from '@/domain/calendar';
import { splitCategory } from '@/domain/categories';
import { isReserved } from '@/domain/effects';
import { computeWalletMetrics } from '@/domain/ledger';
import { formatMinor } from '@/domain/money';
import { isPinLockActive } from '@/domain/pinLock';
import { useSpendly } from '@/store/SpendlyContext';
import { homeLayout } from '@/theme/homeLayout';
import { MOTION, useReducedMotion } from '@/theme/motion';
import { useSpendlyTheme } from '@/theme/tokens';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams, useNavigation, usePathname } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  type GestureResponderEvent,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

const rows = [
  ['CLEAR', 'BACKSPACE', 'Transfer', '/'],
  ['7', '8', '9', '*'],
  ['4', '5', '6', '-'],
  ['1', '2', '3', '+'],
  ['Income', '0', '.', 'Spend'],
] as const;
type Key = (typeof rows)[number][number];
const labels: Partial<Record<Key, string>> = {
  CLEAR: 'AC',
  BACKSPACE: 'Backspace',
  Transfer: 'Transfer between wallets',
  '/': '÷',
  '*': '×',
  '-': '−',
};
const nav = [
  ['History', 'time-outline', '/history'],
  ['Dashboard', 'bar-chart-outline', '/analytics'],
  ['Groups', 'people-outline', '/groups'],
  ['Menu', 'menu-outline', null],
] as const;
const errors = {
  empty: 'Enter an amount',
  invalid: 'Finish the calculation',
  overflow: 'Amount exceeds the limit',
  non_positive: 'Enter a positive amount of at least 0.01',
  divide_by_zero: 'Cannot divide by zero',
};
const blank = (walletId: string): Details => ({ walletId, note: '', category: '' });

// Singleton web keyboard dispatcher so duplicate hidden Stack mounts can never multiply keypresses.
let activeWebKeydown: ((e: KeyboardEvent) => void) | null = null;
let webKeydownListenerBound = false;
function handleGlobalWebKeydown(e: KeyboardEvent) {
  activeWebKeydown?.(e);
}

interface CalcKeyProps {
  k: Key;
  colIndex: number;
  size: number;
  bg: string;
  fg: string;
  displayLabel: string;
  a11yLabel: string;
  disabled: boolean;
  isAction: boolean;
  reducedMotion: boolean;
  radiusFactor:number;
  borderWidth:number;
  borderColor:string;
  onPress: (key: Key) => void;
}

const CalcKey = React.memo(function CalcKey({
  k,
  size,
  bg,
  fg,
  displayLabel,
  a11yLabel,
  disabled,
  isAction,
  reducedMotion,
  radiusFactor,borderWidth,borderColor,
  onPress,
}: CalcKeyProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const touchGate = useRef(new KeypadTapGate()).current;
  const immediate = usesImmediateTouch(k, Platform.OS !== 'web');
  const handleTouchStart = useCallback((event: GestureResponderEvent) => {
    if (disabled || !immediate) return;
    const id = event.nativeEvent.changedTouches?.[0]?.identifier ?? event.nativeEvent.identifier ?? null;
    if (id === null) return;
    touchGate.start(id);
    onPress(k);
  }, [disabled, immediate, k, onPress, touchGate]);
  const handlePress = useCallback((event: GestureResponderEvent) => {
    if (disabled) return;
    const id = event.nativeEvent.changedTouches?.[0]?.identifier ?? event.nativeEvent.identifier ?? null;
    // Native arithmetic touch-down already accepted the token. A non-touch
    // activation (screen reader, keyboard) still uses onPress, as do all
    // ledger-writing actions and the transfer / clear controls.
    if (!immediate || touchGate.release(id)) onPress(k);
  }, [disabled, immediate, k, onPress, touchGate]);

  const animateTo = useCallback(
    (target: number) => {
      if (reducedMotion) {
        scale.setValue(target);
        return;
      }
      Animated.timing(scale, {
        toValue: target,
        duration: MOTION.buttonPressMs,
        easing: MOTION.easeOut,
        useNativeDriver: true,
      }).start();
    },
    [reducedMotion, scale]
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      testID={'key-' + k}
      disabled={disabled}
      android_disableSound
      onTouchStart={immediate ? handleTouchStart : undefined}
      onTouchCancel={immediate ? () => touchGate.cancel() : undefined}
      onPressIn={() => animateTo(0.93)}
      onPressOut={() => animateTo(1)}
      onPress={handlePress}
      style={{ width: size, height: size, opacity: disabled ? 0.5 : 1 }}
    >
      {/* Animate only the artwork: the native touch target stays fixed. */}
      <Animated.View
        pointerEvents="none"
        style={{
          width: size,
          height: size,
          borderRadius: size * radiusFactor,
          borderWidth,borderColor,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: bg,
          transform: [{ scale }],
        }}
      >
        {k === 'BACKSPACE' || k === 'Transfer' ? (
          <Ionicons
            name={k === 'Transfer' ? 'swap-horizontal-outline' : 'backspace-outline'}
            size={size * 0.4}
            color={fg}
          />
        ) : (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              fontSize: size * (isAction ? 0.218 : k === 'CLEAR' ? 0.34 : 0.46),
              fontWeight: isAction ? '700' : '500',
              fontVariant: ['tabular-nums'],
              color: fg,
            }}
          >
            {displayLabel}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

export default function Home() {
  const { user } = useSpendly();
  return <Calculator key={user?.id ?? 'local'} />;
}

function Calculator() {
  const t = useSpendlyTheme();
  const {
    value: { haptics, keyHaptics, mask, language, showQuickCategories, showBudgetPreview, walletConfigs },
  } = usePreferences();
  const reducedMotion = useReducedMotion();
  const label = useCallback(
    (key: Key) =>
      language === 'Bangla' && key === 'Income'
        ? 'Ay'
        : language === 'Bangla' && key === 'Spend'
          ? 'Khoroch'
          : (labels[key] ?? key),
    [language]
  );

  const {
    activeWallet: w,
    todayIso,
    setActiveWalletId,
    transactions,
    addTransaction,
    deleteTransaction,
    wallets,
  } = useSpendly();
  const fixedPlans=useFixedCostPlans(wallets);
  const fixedObligations=useMemo(()=>new Map(wallets.map(wallet=>[wallet.id,fixedCostRows(fixedPlans.get(wallet.id)?.settings??EMPTY_FIXED_COSTS,transactions,wallet.id)])),[wallets,transactions,fixedPlans]);
  const hasFixedReserves=useMemo(()=>[...fixedObligations.values()].some(rows=>rows.some(row=>!row.paid)),[fixedObligations]);
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const [measured, setMeasured] = useState<{ w: number; h: number } | null>(null);
  const inDesktopShell = useDesktopShell();
  const rawW = measured && measured.w > 0 ? measured.w : width - inset.left - inset.right;
  const rawH = measured && measured.h > 0 ? measured.h : height - inset.top - inset.bottom;
  const contentWidth = inDesktopShell ? Math.max(640, width - 248 - 48) : rawW;
  const { body, pad, wide, gap, size } = homeLayout(
    contentWidth,
    inDesktopShell ? height - inset.top - inset.bottom : rawH,
    wallets.length > 1,
    (showQuickCategories !== false ? 34 : 0)+(hasFixedReserves?16:0),
    inDesktopShell
  );
  const recentTxs = useMemo(() => {
    if (!inDesktopShell || !w) return [];
    return transactions
      .filter(
        (tx) =>
          (tx.walletId === w.id || tx.transferWalletId === w.id) &&
          !tx.deletedAt &&
          !isReserved(tx.category)
      )
      .slice(0, 4);
  }, [inDesktopShell, w, transactions]);
  const openWallet = useCallback(() => router.navigate('/wallets'), []);
  const { quickCategories } = useCatalog();
  const { expr, write, details, edit, limited, setLimited, draft, pressKey, readInput } = useDraft();
  const [sheet, show] = useState<'More' | 'Details' | 'Transfer' | null>(null);

  const [message, say] = useState('');
  const [receipt, notify] = useState<{ id: string; label: string } | null>(null);
  const [switching, switchWallet] = useState(false);
  const [busy, wait] = useState(false);
  const lock = useRef(false);

  const receiptAnim = useRef(new Animated.Value(0)).current;
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const params = useLocalSearchParams<{ repeatId?: string }>();
  const path = usePathname();
  const navigation = useNavigation();
  const [isFocused, setIsFocused] = useState(true);
  useEffect(() => {
    const unsubFocus = navigation?.addListener?.('focus', () => {
      setIsFocused(true);
    });
    const unsubBlur = navigation?.addListener?.('blur', () => {
      setIsFocused(false);
      show(null);
    });
    return () => {
      if (typeof unsubFocus === 'function') unsubFocus();
      if (typeof unsubBlur === 'function') unsubBlur();
    };
  }, [navigation]);
  const result = evaluatePost(expr);
  const color = t.operatorInk;
  const meta = details.walletId === w?.id ? details : blank(w?.id ?? '');
  const activeMetrics = useMemo(
    () => (w ? computeWalletMetrics(w, transactions, todayIso) : null),
    [w, transactions, todayIso]
  );
  const activeWalletCfg = useMemo(
    () => (w ? resolveWalletCardConfig(w.id, w.kind, walletConfigs) : null),
    [w, walletConfigs]
  );
  const budgetPreview = useMemo(() => {
    if (
      !w ||
      !activeMetrics ||
      showBudgetPreview === false ||
      mask ||
      !result.ok ||
      result.minor <= 0 ||
      limited
    ) {
      return null;
    }
    const after=walletCashWithReserves(activeMetrics.balanceMinor,activeMetrics.remainingDays,activeMetrics.isPeriodEnded,fixedObligations.get(w.id)??[],result.minor);
    const balanceText = formatMinor(after.usableCashMinor, w.currencyCode, { hideZeroDecimals: true });
    const prefix=after.showSecondaryLine?'After spend usable':'After spend';
    if (activeWalletCfg?.hasBudgetEnd && !activeMetrics.isPeriodEnded) {
      const dailyText = formatMinor(after.dailyBudgetMinor, w.currencyCode, { hideZeroDecimals: true });
      return {
        text: `${prefix}: ${balanceText} · ${dailyText}/day`,
        over: after.usableCashMinor < 0,
      };
    }
    return {text:`${prefix}: ${balanceText}`,over:after.usableCashMinor<0};
  }, [w, activeMetrics, activeWalletCfg, showBudgetPreview, mask, result, limited,fixedObligations]);

  const prevWalletIdRef = useRef<string | undefined>(w?.id);
  useEffect(() => {
    if (w && prevWalletIdRef.current && prevWalletIdRef.current !== w.id && details.walletId !== w.id) {
      edit(blank(w.id));
    }
    prevWalletIdRef.current = w?.id;
  }, [w?.id, details.walletId, edit]);

  useEffect(() => {
    if (!receipt) {
      receiptAnim.setValue(0);
      return;
    }
    if (reducedMotion) {
      receiptAnim.setValue(1);
    } else {
      receiptAnim.setValue(0);
      Animated.timing(receiptAnim, {
        toValue: 1,
        duration: MOTION.txFeedbackMs,
        easing: MOTION.easeOut,
        useNativeDriver: true,
      }).start();
    }
    const handle = setTimeout(() => notify(null), 12000);
    return () => clearTimeout(handle);
  }, [receipt, reducedMotion, receiptAnim]);

  useEffect(() => {
    if (!params.repeatId || path !== '/') return;
    const tx = transactions.find((x) => x.id === params.repeatId);
    if (
      tx &&
      tx.type !== 'transfer' &&
      tx.category !== 'Opening Balance' &&
      wallets.some((wallet) => wallet.id === tx.walletId)
    ) {
      setActiveWalletId(tx.walletId);
      const previous = evaluatePost(tx.expression ?? '');
      write(
        previous.ok && previous.minor === tx.amountMinor
          ? previous.cleanedExpression
          : formatMinor(tx.amountMinor, 'BDT', { includeCurrency: false }).replace(/,/g, '')
      );
      edit({ walletId: tx.walletId, note: tx.note, category: tx.category });
      draft.current.reset();
      setLimited(false);
    }
    router.setParams({ repeatId: undefined });
  }, [params.repeatId, path, transactions, wallets, setActiveWalletId, write, edit, draft, setLimited]);

  const post = useCallback(
    async (type: 'income' | 'expense') => {
      const { expression, limited: inputLimited } = readInput();
      if (!w || lock.current || switching || inputLimited) return;
      if (meta.direction && meta.direction!==type) {
        say(meta.direction==='expense'?'This draft is an expense. Tap Spend.':'This draft is income. Tap Income.');
        return;
      }
      const postResult = evaluatePost(expression);
      if (!postResult.ok) {
        say(errors[postResult.error]);
        return;
      }
      lock.current = true;
      wait(true);

      try {
        const tx = await draft.current.post(expression, type, (draftId, amountMinor) =>
          addTransaction({
            ...meta,
            type,
            draftId,
            amountMinor,
            expression,
            category: meta.category.trim() || 'Uncategorized',
          })
        );
        if (!tx) return;
        write('');
        edit(blank(w.id));
        say('');
        const amtDisplay = mask
          ? '••••'
          : formatMinor(tx.amountMinor, w.currencyCode, { hideZeroDecimals: true });
        notify({
          id: tx.id,
          label: (type === 'expense' ? '−' : '+') + amtDisplay + ' · ' + w.name,
        });
        if (haptics && Platform.OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        }
      } catch {
        say('Could not confirm. Tap the same action to retry.');
      } finally {
        wait(false);
        lock.current = false;
      }
    },
    [w, switching, readInput, draft, addTransaction, meta, write, edit, mask, haptics]
  );

  const undo = useCallback(async () => {
    if (!receipt || lock.current) return;
    lock.current = true;
    wait(true);
    try {
      await deleteTransaction(receipt.id);
      notify(null);
      say('Entry removed');
    } catch {
      say('Could not undo. Check History.');
    } finally {
      lock.current = false;
      wait(false);
    }
  }, [receipt, deleteTransaction]);

  const press = useCallback(
    (key: Key) => {
      if (lock.current || sheet) return;
      say('');
      if (key === 'Income' || key === 'Spend') {
        void post(key === 'Income' ? 'income' : 'expense');
        return;
      }
      if (key === 'Transfer') {
        show('Transfer');
      } else {
        if (key === 'CLEAR') edit(blank(w?.id ?? ''));
        pressKey(key);
      }
      // Enter the amount first; tactile feedback must never gate input.
      if (keyHaptics && Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
    },
    [sheet, post, keyHaptics, edit, w?.id, pressKey]
  );

  const pressRef = useRef(press);
  pressRef.current = press;
  // Keep key components memoized across expression changes; dispatch events
  // to the latest handler without waiting for a keypad re-render.
  const dispatchPress = useCallback((key: Key) => pressRef.current(key), []);

  useEffect(() => {
    if (Platform.OS !== 'web' || path !== '/' || !isFocused || sheet) return;
    function handle(e: KeyboardEvent) {
      if (isPinLockActive()) return;
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      if (
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLTextAreaElement ||
        targetEl instanceof HTMLSelectElement ||
        targetEl?.isContentEditable ||
        document.querySelector('[aria-modal="true"]')
      ) {
        return;
      }
      if (e.key === 'Enter') {
        if (targetEl?.closest('button, a[href], [role="button"]')) {
          return;
        }
        e.preventDefault();
        pressRef.current(e.shiftKey ? 'Income' : 'Spend');
        return;
      }
      const key = rows
        .flat()
        .find((k) => k === e.key || labels[k] === e.key || (k === 'CLEAR' && e.key === 'Escape'));
      if (key) {
        e.preventDefault();
        pressRef.current(key);
      }
    }
    if (!webKeydownListenerBound && typeof window !== 'undefined') {
      window.addEventListener('keydown', handleGlobalWebKeydown);
      webKeydownListenerBound = true;
    }
    activeWebKeydown = handle;
    return () => {
      if (activeWebKeydown === handle) {
        activeWebKeydown = null;
      }
    };
  }, [path, isFocused, sheet]);

  if (!w) {
    return (
      <Pressable onPress={() => router.navigate('/wallets')} style={{ padding: 48 }}>
        <Text style={{ color: t.textPrimary }}>Create a wallet</Text>
      </Pressable>
    );
  }

  const statusRow = (
    <View
      accessibilityLiveRegion="polite"
      style={{
        height: inDesktopShell ? undefined : 26,
        minHeight: inDesktopShell ? 28 : 26,
        marginTop: inDesktopShell ? 4 : 0,
        marginBottom: inDesktopShell ? 0 : -2,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: receipt ? 'flex-start' : 'space-between',
        gap: 8,
      }}
    >
      {receipt && !message && !limited ? (
        <Animated.View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            opacity: receiptAnim,
            transform: [
              {
                translateY: receiptAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [8, 0],
                }),
              },
            ],
          }}
        >
          <Text
            testID="receipt"
            numberOfLines={1}
            style={{ color: t.textPrimary, flex: 1, fontWeight: '600', fontSize: 12.5 }}
          >
            {receipt.label}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit last transaction"
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            style={{ paddingHorizontal: 10, paddingVertical: 4, minWidth: 48, minHeight: 28, justifyContent: 'center', alignItems: 'center' }}
            onPress={() => router.navigate({ pathname: '/history', params: { editId: receipt.id } })}
          >
            <Text style={{ color, fontWeight: '700', fontSize: 12.5 }}>Edit</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo last transaction"
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
            style={{ paddingHorizontal: 10, paddingVertical: 4, minWidth: 48, minHeight: 28, justifyContent: 'center', alignItems: 'center' }}
            onPress={() => void undo()}
          >
            <Text style={{ color, fontWeight: '700', fontSize: 12.5 }}>Undo</Text>
          </Pressable>
        </Animated.View>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text numberOfLines={1} style={{ color: t.textSecondary, fontSize: 12.5, flexShrink: 1 }}>
            {limited
              ? 'Limit reached. Use backspace or AC.'
              : message || (!result.ok && expr ? errors[result.error] : meta.category || meta.note || '')}
          </Text>
          {budgetPreview && !message && (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={{
                color: budgetPreview.over ? t.expense : t.textSecondary,
                fontSize: 12,
                fontWeight: '600',
                fontVariant: ['tabular-nums'],
                textAlign: 'right',
                marginLeft: 'auto',
              }}
            >
              {budgetPreview.text}
            </Text>
          )}
        </View>
      )}
    </View>
  );

  const quickTints = t.isDark
    ? [
        { bg: 'rgba(245, 158, 11, 0.13)', border: 'rgba(245, 158, 11, 0.22)', text: '#FBBF24', activeBg: '#D97706' },
        { bg: 'rgba(59, 130, 246, 0.13)', border: 'rgba(59, 130, 246, 0.22)', text: '#60A5FA', activeBg: '#2563EB' },
        { bg: 'rgba(236, 72, 153, 0.13)', border: 'rgba(236, 72, 153, 0.22)', text: '#F472B6', activeBg: '#DB2777' },
        { bg: 'rgba(139, 92, 246, 0.13)', border: 'rgba(139, 92, 246, 0.22)', text: '#A78BFA', activeBg: '#7C3AED' },
        { bg: t.keyOpBg, border: t.keyBorderColor === 'transparent' ? t.border : t.keyBorderColor, text: t.operatorInk, activeBg: t.accent },
      ]
    : [
        { bg: '#FFF5E8', border: '#FDE5C6', text: '#B45309', activeBg: '#D97706' },
        { bg: '#EDF5FF', border: '#D4E6FF', text: '#1D4ED8', activeBg: '#2563EB' },
        { bg: '#FDF0F6', border: '#FAD8E9', text: '#BE185D', activeBg: '#DB2777' },
        { bg: '#F3F0FF', border: '#E2DAFF', text: '#6D28D9', activeBg: '#7C3AED' },
        { bg: t.keyOpBg, border: t.keyBorderColor === 'transparent' ? t.border : t.keyBorderColor, text: t.operatorInk, activeBg: t.accent },
      ];

  const preview = result.ok && result.hasOperator && !limited;
  const isPhoneLandscape = wide && !inDesktopShell;
  const isCompactPortrait = !wide && !inDesktopShell && rawH < 680;
  const overview = (
    <View
      style={{
        width: body,
        flexGrow: 0,
        justifyContent: isPhoneLandscape ? 'center' : 'flex-start',
        gap: inDesktopShell ? 14 : isPhoneLandscape || isCompactPortrait ? 4 : 6,
      }}
    >
      <WalletRail width={body} disabled={busy} lock={switchWallet} open={openWallet} fixedObligations={fixedObligations} />
      <View
        style={
          inDesktopShell
            ? {
                backgroundColor: t.surface,
                borderColor: t.border,
                borderWidth: 1,
                borderRadius: 20,
                paddingHorizontal: 18,
                paddingVertical: 14,
                gap: 6,
              }
            : { flexShrink: 0 }
        }
      >
        <View
          style={{
            height: inDesktopShell ? undefined : isPhoneLandscape ? 64 : isCompactPortrait ? 72 : 108,
            minHeight: inDesktopShell ? 108 : isPhoneLandscape ? 64 : isCompactPortrait ? 72 : 108,
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
            paddingTop: inDesktopShell ? 4 : 0,
            gap: isPhoneLandscape || isCompactPortrait ? 1 : 4,
          }}
        >
          <ScrollView
            ref={scroll}
            horizontal
            style={{ flexGrow: 0, maxWidth: inDesktopShell ? body - 36 : body }}
            showsHorizontalScrollIndicator={false}
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          >
            <Text
              testID="expression"
              style={{
                letterSpacing: preview ? -0.8 : -1.4,
                fontSize: isPhoneLandscape ? (preview ? 22 : 38) : preview ? 34 : 58,
                lineHeight: isPhoneLandscape ? (preview ? 26 : 44) : preview ? 40 : 66,
                fontWeight: '600',
                fontVariant: ['tabular-nums'],
                color: t.textPrimary,
              }}
            >
              {(expr || '0').split(/([+*/-])/).map((piece, i) => (
                <Text key={i} style={{ color: i % 2 ? color : t.textPrimary }}>
                  {piece === '*' ? '×' : piece === '/' ? '÷' : piece === '-' ? '−' : piece}
                </Text>
              ))}
            </Text>
          </ScrollView>
          {preview && (
            <Text
              testID="result"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontSize: isPhoneLandscape ? 28 : 46,
                lineHeight: isPhoneLandscape ? 32 : 52,
                letterSpacing: -1.0,
                color: t.textPrimary,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatMinor(result.minor, w.currencyCode, { hideZeroDecimals: true })}
            </Text>
          )}
        </View>
        {inDesktopShell || isPhoneLandscape ? statusRow : null}
        {inDesktopShell ? (
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 10,
              marginTop: 2,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Text style={{ color: t.textMuted, fontSize: 11.5, fontWeight: '500' }}>
              Keyboard: 0–9 · + − × ÷ · Enter = Spend · Shift+Enter = Income
            </Text>
          </View>
        ) : null}
      </View>

      {inDesktopShell ? (
        <View
          style={{
            backgroundColor: t.surface,
            borderColor: t.border,
            borderWidth: 1,
            borderRadius: 20,
            padding: 16,
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: t.textPrimary, fontSize: 13.5, fontWeight: '700' }}>
              Recent Activity · {w.name}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => router.navigate('/history')}>
              <Text style={{ color: t.accent, fontSize: 12.5, fontWeight: '700' }}>View all →</Text>
            </Pressable>
          </View>
          {recentTxs.length === 0 ? (
            <Text style={{ color: t.textMuted, fontSize: 12.5 }}>
              No transactions yet. Type an amount and press Enter or Spend.
            </Text>
          ) : (
            recentTxs.map((tx) => {
              const isInc = tx.type === 'income';
              const isTr = tx.type === 'transfer';
              const isIncomingTr = isTr && tx.transferWalletId === w.id && tx.walletId !== w.id;
              const amtColor = isTr ? (isIncomingTr ? t.income : t.textSecondary) : isInc ? t.income : t.expense;
              const prefix = isTr ? (isIncomingTr ? '+⇄ ' : '⇄ ') : isInc ? '+' : '−';
              const title = tx.category?.trim() && tx.category !== 'General' ? tx.category : tx.note?.trim() || (isTr ? (isIncomingTr ? 'Transfer in' : 'Transfer out') : isInc ? 'Income' : 'Uncategorized');
              return (
                <Pressable
                  key={tx.id}
                  accessibilityRole="button"
                  onPress={() => router.navigate({ pathname: '/history', params: { editId: tx.id } })}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: 6,
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, paddingRight: 10 }}>
                    <Text numberOfLines={1} style={{ color: t.textPrimary, fontSize: 13, fontWeight: '600' }}>
                      {title}
                    </Text>
                    <Text numberOfLines={1} style={{ color: t.textMuted, fontSize: 11.5 }}>
                      {localDay(tx)}
                      {tx.note && tx.note !== title ? ` · ${tx.note}` : ''}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: amtColor,
                      fontSize: 13.5,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {mask ? '••••' : `${prefix}${formatMinor(tx.amountMinor, w.currencyCode, { hideZeroDecimals: true })}`}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </View>
  );

  const quickCategoriesRow = showQuickCategories !== false ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        width: '100%',
        paddingBottom: 2,
      }}
    >
      {quickCategories.map((cat, idx) => {
        const active = splitCategory(meta.category).main === cat;
        const tint = quickTints[idx % 4]!;
        return (
          <Pressable
            key={cat}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (keyHaptics && Platform.OS !== 'web') {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              }
              edit({ ...meta, category: active ? '' : cat });
            }}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: inDesktopShell ? 8 : 5,
              paddingVertical: inDesktopShell ? 8 : isPhoneLandscape ? 5 : 6,
              borderRadius: 999,
              backgroundColor: active ? tint.activeBg : tint.bg,
              borderWidth: 1,
              borderColor: active ? tint.activeBg : 'transparent',
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              style={{
                fontSize: isPhoneLandscape ? 11 : 12,
                fontWeight: active ? '700' : '600',
                color: active ? '#FFFFFF' : tint.text,
              }}
            >
              {cat}
            </Text>
          </Pressable>
        );
      })}
      {(() => {
        const selectedMain = splitCategory(meta.category).main;
        const customSelected = Boolean(selectedMain && !quickCategories.includes(selectedMain));
        const moreTint = quickTints[4]!;
        return (
          <Pressable
            key="quick-more"
            accessibilityRole="button"
            accessibilityLabel="More categories"
            accessibilityState={{ selected: customSelected }}
            onPress={() => {
              if (keyHaptics && Platform.OS !== 'web') {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              }
              show('Details');
            }}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: inDesktopShell ? 8 : 5,
              paddingVertical: inDesktopShell ? 8 : isPhoneLandscape ? 5 : 6,
              borderRadius: 999,
              backgroundColor: customSelected ? moreTint.activeBg : moreTint.bg,
              borderWidth: 1,
              borderColor: customSelected ? moreTint.activeBg : 'transparent',
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              style={{
                fontSize: isPhoneLandscape ? 11 : 12,
                fontWeight: customSelected ? '700' : '600',
                color: customSelected ? '#FFFFFF' : moreTint.text,
              }}
            >
              {customSelected ? selectedMain : 'More'}
            </Text>
          </Pressable>
        );
      })()}
    </View>
  ) : null;

  const navRow = !inDesktopShell ? (
    <View
      style={{
        flexDirection: 'row',
        borderTopWidth: 1,
        borderColor: t.border,
        paddingTop: isPhoneLandscape ? 2 : 4,
        paddingBottom: isPhoneLandscape ? 0 : 2,
      }}
    >
      {nav.map(([name, icon, url]) => (
        <Pressable
          key={name}
          testID={'nav-' + name}
          accessibilityLabel={name}
          accessibilityRole="button"
          disabled={busy}
          onPress={() =>
            url === '/analytics'
              ? router.navigate({ pathname: url, params: { section: 'dashboard' } })
              : url
                ? router.navigate(url)
                : show('More')
          }
          style={({ pressed }) => ({
            backgroundColor: pressed ? t.keyBg : undefined,
            borderRadius: 12,
            flex: 1,
            minHeight: isPhoneLandscape ? 40 : 44,
            alignItems: 'center',
            justifyContent: 'center',
            gap: isPhoneLandscape ? 1 : 2,
          })}
        >
          <Ionicons name={icon} size={isPhoneLandscape ? 19 : 21} color={t.textPrimary} />
          <Text style={{ fontSize: isPhoneLandscape ? 10.5 : 11, fontWeight: '600', color: t.textPrimary }}>{name}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;

  const overviewWithLandscapeControls = isPhoneLandscape ? (
    <View style={{ width: body, justifyContent: 'center', gap: 6 }}>
      {overview}
      {quickCategoriesRow}
      {navRow}
    </View>
  ) : overview;

  const keypad = (
    <View
      style={
        inDesktopShell
          ? {
              width: pad + 36,
              gap: gap + 4,
              backgroundColor: t.surface,
              borderColor: t.border,
              borderWidth: 1,
              borderRadius: 24,
              padding: 18,
            }
          : { width: pad, gap }
      }
    >
      {!inDesktopShell && !isPhoneLandscape ? statusRow : null}
      {!isPhoneLandscape ? quickCategoriesRow : null}
      {!isPhoneLandscape ? navRow : null}
      {rows.map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          {row.map((key, i) => {
            const action = key === 'Spend' || key === 'Income';
            const bg =
              key === 'Spend'
                ? '#FF947F'
                : key === 'Income'
                  ? '#A4F2BF'
                  : i === 3
                    ? t.keyOpBg
                    : t.keyBg;
            const fg = action
              ? '#101010'
              : key === 'Transfer'
                ? color
                : i === 3 || key === 'CLEAR'
                  ? color
                  : t.textPrimary;
            const a11yLabel =
              key === 'CLEAR'
                ? 'Clear all'
                : key === '/'
                  ? 'Divide'
                  : key === '*'
                    ? 'Multiply'
                    : key === '-'
                      ? 'Subtract'
                      : key === '+'
                        ? 'Add'
                        : label(key);

            return (
              <CalcKey
                key={key}
                k={key}
                colIndex={i}
                size={size}
                bg={bg}
                fg={fg}
                displayLabel={label(key)}
                a11yLabel={a11yLabel}
                disabled={busy || (action && (switching || limited))}
                isAction={action}
                reducedMotion={reducedMotion}
                radiusFactor={t.keyRadiusFactor}
                borderWidth={t.keyBorderWidth}
                borderColor={t.keyBorderColor}
                onPress={dispatchPress}
              />
            );
          })}
        </View>
      ))}
    </View>
  );

  const canvasBg = inDesktopShell ? (t.isDark ? '#000000' : '#F3F5F8') : t.bg;
  const allowPortraitScroll = !wide && !inDesktopShell && rawH < 600;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: canvasBg }}>
      <View
        style={{ flex: 1 }}
        onLayout={(e) => {
          const { width: lw, height: lh } = e.nativeEvent.layout;
          if (lw > 0 && lh > 0) {
            setMeasured((prev) =>
              prev && Math.abs(prev.w - lw) < 2 && Math.abs(prev.h - lh) < 2
                ? prev
                : { w: lw, h: lh }
            );
          }
        }}
      >
        {wide || inDesktopShell || allowPortraitScroll ? (
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              paddingTop: inDesktopShell ? 24 : 6,
              paddingBottom: inDesktopShell ? 24 : 8,
              paddingHorizontal: inDesktopShell ? 24 : 0,
              alignItems: inDesktopShell ? 'flex-start' : 'center',
              flexDirection: wide || inDesktopShell ? 'row' : 'column',
              justifyContent: wide || inDesktopShell ? 'center' : 'space-between',
              gap: inDesktopShell ? 24 : wide ? 32 : 4,
            }}
          >
            {overviewWithLandscapeControls}
            {keypad}
          </ScrollView>
        ) : (
          <View
            style={{
              flex: 1,
              paddingTop: 4,
              paddingBottom: 8,
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
            }}
          >
            {overviewWithLandscapeControls}
            {keypad}
          </View>
        )}
      </View>
      {sheet && (
        <HomeSheet
          amount={result.ok ? result.minor : 0}
          expression={expr}
          initial={sheet}
          details={meta}
          close={() => show(null)}
          apply={(v) => {
            setActiveWalletId(v.walletId);
            edit(v);
            show(null);
          }}
          onDebtComplete={(tx) => {
            write('');
            edit(blank(w.id));
            draft.current.reset();
            setLimited(false);
            say(tx.type === 'expense' ? 'Lent · saved in Lend & Borrow' : 'Borrowed · saved in Lend & Borrow');
            notify(null);
          }}
          onTransferComplete={(tx, destName) => {
            write('');
            edit(blank(w.id));
            say('');
            const amtDisplay = mask
              ? '••••'
              : formatMinor(tx.amountMinor, w.currencyCode, { hideZeroDecimals: true });
            notify({
              id: tx.id,
              label: `⇄ ${amtDisplay} · ${w.name} → ${destName}`,
            });
            if (haptics && Platform.OS !== 'web') {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
            }
          }}
          load={(v) => {
            if (!wallets.some(wallet=>wallet.id===v.walletId&&!wallet.archived&&!wallet.deletedAt)) return;
            setActiveWalletId(v.walletId);
            write(v.expression);
            edit({walletId:v.walletId,category:v.category,note:v.note??'',direction:v.direction});
            draft.current.reset();
            setLimited(false);
            show(null);
          }}
        />
      )}
    </SafeAreaView>
  );
}
