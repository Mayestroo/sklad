import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/ui/Text';
import * as Haptics from 'expo-haptics';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { ApiError, API_BASE_URL } from '@/lib/api';
import { errorText, NoTenantError, useSession } from '@/lib/session';
import { PillButton } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { radius, type, useColors } from '@/ui/theme';

export default function SignIn() {
  const c = useColors();
  const { t, signIn, locale, setLocale } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!email.trim() || password.length < 6) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (e instanceof NoTenantError) setError(t('auth.noTenant'));
      else if (e instanceof ApiError && e.status === 401) setError(t('auth.failed'));
      else setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    // Scrolls the focused field (and the button under it) above the keyboard on both platforms.
    <KeyboardAwareScrollView
      bottomOffset={96}
      style={{ flex: 1, backgroundColor: c.groupedBackground }}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.langRow}>
        {(['uz', 'ru'] as const).map((l) => (
          <Pressable
            key={l}
            onPress={() => setLocale(l)}
            accessibilityRole="button"
            accessibilityState={{ selected: locale === l }}
            style={[styles.lang, locale === l && { backgroundColor: c.fill }]}
          >
            <Text style={[type.subhead, { color: locale === l ? c.label : c.secondaryLabel, fontWeight: '600' }]}>
              {l === 'uz' ? "O'zbekcha" : 'Русский'}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.logo, { backgroundColor: c.tint }]}>
        <Icon name={icons.box} size={40} color="#FFFFFF" />
      </View>
      <Text style={[type.largeTitle, { color: c.label, textAlign: 'center' }]}>{t('app.name')}</Text>
      <Text style={[type.body, { color: c.secondaryLabel, textAlign: 'center', marginBottom: 28 }]}>
        {t('auth.subtitle')}
      </Text>

      <View style={[styles.group, { backgroundColor: c.cell }]}>
        <TextInput
          selectionColor={c.tint}
          value={email}
          onChangeText={setEmail}
          placeholder={t('auth.email')}
          placeholderTextColor={c.tertiaryLabel as string}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
          accessibilityLabel={t('auth.email')}
          style={[type.body, styles.input, { color: c.label }]}
        />
        <View style={[styles.sep, { backgroundColor: c.separator }]} />
        <TextInput
          selectionColor={c.tint}
          value={password}
          onChangeText={setPassword}
          placeholder={t('auth.password')}
          placeholderTextColor={c.tertiaryLabel as string}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
          accessibilityLabel={t('auth.password')}
          style={[type.body, styles.input, { color: c.label }]}
        />
      </View>

      {error ? (
        <Text
          style={[type.footnote, { color: c.red, marginTop: 12, textAlign: 'center' }]}
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}

      <View style={{ marginTop: 24 }}>
        <PillButton
          large
          prominent
          label={t('auth.submit')}
          onPress={submit}
          loading={busy}
          disabled={!email.trim() || password.length < 6}
        />
      </View>

      {__DEV__ ? (
        <Text style={[type.caption, { color: c.tertiaryLabel, textAlign: 'center', marginTop: 24 }]}>
          {t('auth.server')}: {API_BASE_URL}
        </Text>
      ) : null}
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: 24, maxWidth: 480, width: '100%', alignSelf: 'center' },
  langRow: { flexDirection: 'row', alignSelf: 'center', gap: 4, marginBottom: 32 },
  lang: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  logo: {
    width: 84,
    height: 84,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  group: { borderRadius: radius.cell, borderCurve: 'continuous', overflow: 'hidden' },
  input: { paddingHorizontal: 18, paddingVertical: 16 },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 18 },
});
