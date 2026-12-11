import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { API_CONFIG } from '@/lib/api';
import { queryClient } from '@/lib/query';
import { SessionProvider, useSession } from '@/lib/session';
import { PushSync } from '@/features/push';
import { EmptyState } from '@/ui/Bits';
import { DialogHost } from '@/ui/Dialog';
import { icons } from '@/ui/Icon';
import { headerScreen, sheetScreen } from '@/ui/stack';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <SafeAreaProvider>
      {/* Edge-to-edge Android no longer resizes for the keyboard; this keeps focused fields visible. */}
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
              <RootNavigator />
              <DialogHost />
              <StatusBar style="auto" />
            </ThemeProvider>
          </SessionProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { status, t } = useSession();

  useEffect(() => {
    if (status !== 'loading' || !API_CONFIG.ok) void SplashScreen.hideAsync();
  }, [status]);

  if (!API_CONFIG.ok) {
    return (
      <EmptyState
        icon={icons.warning}
        title={t('config.title')}
        message={t(`config.${API_CONFIG.reason}`, { value: API_CONFIG.value ?? '' })}
      />
    );
  }

  if (status === 'loading') return null;

  return (
    <>
    {status === 'signedIn' ? <PushSync /> : null}
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="(tabs)" />
        {/* Creation flows are sheets over the tabs, like Mail's compose. */}
        <Stack.Screen name="sale-new" options={sheetScreen} />
        <Stack.Screen name="payment-new" options={sheetScreen} />
        <Stack.Screen name="purchase-new" options={sheetScreen} />
        <Stack.Screen name="purchase-pay" options={sheetScreen} />
        <Stack.Screen name="return-new" options={sheetScreen} />
        <Stack.Screen name="order-dispatch" options={sheetScreen} />
        <Stack.Screen name="price-list-form" options={sheetScreen} />
        <Stack.Screen name="price-edit" options={sheetScreen} />
        <Stack.Screen name="stock-new" options={sheetScreen} />
        <Stack.Screen name="product-new" options={sheetScreen} />
        <Stack.Screen name="counterparty-form" options={sheetScreen} />
        <Stack.Screen name="deal-form" options={sheetScreen} />
        <Stack.Screen name="act-form" options={sheetScreen} />
        <Stack.Screen name="act-pay" options={sheetScreen} />
        <Stack.Screen name="production-new" options={sheetScreen} />
        <Stack.Screen name="production-finish" options={sheetScreen} />
        <Stack.Screen name="production-cancel" options={sheetScreen} />
        <Stack.Screen name="expense-form" options={sheetScreen} />
        <Stack.Screen
          name="scan"
          options={{ ...headerScreen, presentation: 'fullScreenModal', title: t('scan.title') }}
        />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
    </>
  );
}
