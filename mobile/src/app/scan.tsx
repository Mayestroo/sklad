import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import type { Product } from '@shared/types/inventory';
import { api, ApiError } from '@/lib/api';
import { localized } from '@/lib/api-url';
import { errorText, useSession } from '@/lib/session';
import { isPurchasable } from '@/lib/purchase-draft-math';
import { isStockable } from '@/lib/stock-doc-math';
import { productDraft } from '@/features/product-draft';
import { purchaseDraft } from '@/features/purchase-draft';
import { stockDraft } from '@/features/stock-draft';
import { addProductToDraft } from '@/features/sale-actions';
import { EmptyState } from '@/ui/Bits';
import { Spinner } from '@/ui/Spinner';
import { Icon, icons } from '@/ui/Icon';
import { type, useColors } from '@/ui/theme';

/**
 * Barcode scanner. `mode=sale` / `purchase` / `stock` adds the product to
 * the sale, purchase receipt or warehouse document being composed;
 * `mode=barcode` writes the code into the new product form; otherwise it
 * opens the product card, or offers to create one for an unknown code.
 */
export default function Scan() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const { mode } = useLocalSearchParams<{ mode?: 'sale' | 'purchase' | 'stock' | 'barcode' }>();
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastCode = useRef<string | null>(null);

  const onScan = async ({ data }: BarcodeScanningResult) => {
    // The camera reports the same code many times per second.
    if (busy || data === lastCode.current) return;
    lastCode.current = data;
    if (mode === 'barcode') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      productDraft.set({ barcode: data });
      router.back();
      return;
    }
    setBusy(true);
    setUnknownCode(null);
    try {
      const product = await api<Product>(`/inventory/products/barcode/${encodeURIComponent(data)}`);
      if (mode === 'stock' && !isStockable(product)) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setMessage(t('stock.notStockable', { name: localized(product.name, locale) }));
        setTimeout(() => {
          lastCode.current = null;
        }, 1500);
        return;
      }
      if (mode === 'purchase' && !isPurchasable(product)) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setMessage(t('purchases.notPurchasable', { name: localized(product.name, locale) }));
        setTimeout(() => {
          lastCode.current = null;
        }, 1500);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (mode === 'purchase') {
        purchaseDraft.addProduct(product, locale);
        router.back();
      } else if (mode === 'stock') {
        await stockDraft.addProduct(product, locale);
        router.back();
      } else if (mode === 'sale') {
        await addProductToDraft(product, locale);
        setMessage(`✓ ${localized(product.name, locale)}`);
        router.back();
      } else {
        router.back();
        router.push(`/products/${product.id}`);
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const notFound = e instanceof ApiError && e.status === 404;
      setMessage(notFound ? t('products.notFound', { code: data }) : errorText(e, t));
      // Browsing: an unknown code can become a new product card.
      if (notFound && !mode && can('inventory:create')) setUnknownCode(data);
      // Allow scanning the same code again after a short pause.
      setTimeout(() => {
        lastCode.current = null;
      }, 1500);
    } finally {
      setBusy(false);
    }
  };

  const closeButton = () => (
    <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.done')}>
      <Text style={[type.body, { color: c.tint, fontWeight: '600' }]}>{t('common.done')}</Text>
    </Pressable>
  );

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: c.groupedBackground }}>
        <Stack.Screen options={{ headerRight: closeButton }} />
        <EmptyState
          icon={icons.scan}
          title={t('scan.permission')}
          action={permission.canAskAgain ? { label: t('scan.allow'), onPress: () => void requestPermission() } : undefined}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerRight: closeButton, headerTransparent: true, headerTintColor: '#FFFFFF', headerTitleStyle: { color: '#FFFFFF' } }} />
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{
          barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'qr', 'datamatrix'],
        }}
        onBarcodeScanned={busy ? undefined : onScan}
      />
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.frame} />
      </View>
      <View style={styles.bottom} pointerEvents="box-none">
        {unknownCode ? (
          <Pressable
            onPress={() => {
              router.back();
              router.push({ pathname: '/product-new', params: { barcode: unknownCode } });
            }}
            accessibilityRole="button"
            style={[styles.hintPill, styles.createPill, { backgroundColor: c.tint }]}
          >
            <Icon name={icons.plus} size={18} color="#FFFFFF" />
            <Text style={[type.subhead, { color: '#FFFFFF', fontWeight: '600' }]}>{t('productNew.createWithCode')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.hintPill} pointerEvents="none">
          {busy ? <Spinner color="#FFFFFF" /> : <Icon name={icons.scan} size={18} color="#FFFFFF" />}
          <Text style={[type.subhead, { color: '#FFFFFF', flexShrink: 1 }]} accessibilityLiveRegion="polite">
            {message ?? t('scan.hint')}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  frame: { width: '78%', aspectRatio: 1.6, borderRadius: 28, borderCurve: 'continuous', borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 56, alignItems: 'center', paddingHorizontal: 24 },
  createPill: { marginBottom: 12 },
  hintPill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
});
