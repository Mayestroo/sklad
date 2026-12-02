import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { errorText, useSession } from '@/lib/session';
import { showAlert } from '@/ui/Dialog';
import { ErrorState, Loading } from '@/ui/Bits';
import { icons, type IconName } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { useColors } from '@/ui/theme';

interface AuthSessionRow {
  id: string;
  platform: 'web' | 'ios' | 'android' | 'unknown';
  deviceName: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  impersonatedBy: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

const KEY = ['auth-sessions'] as const;

const PLATFORM_ICON: Record<AuthSessionRow['platform'], IconName> = {
  ios: icons.phone,
  android: icons.phone,
  web: icons.globe,
  unknown: icons.lock,
};

/**
 * The user's signed-in devices (GET /auth/sessions). Another device can be
 * signed out one by one or all at once; this one signs out from Ko'proq.
 */
export default function Sessions() {
  const c = useColors();
  const { t } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => api<AuthSessionRow[]>('/auth/sessions') });

  const revoke = useMutation({
    mutationFn: (id: string | 'others') =>
      id === 'others'
        ? api('/auth/sessions', { method: 'DELETE' })
        : api(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showAlert(t('common.error'), errorText(e, t));
    },
  });

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const rows = q.data ?? [];
  const current = rows.filter((r) => r.current);
  const others = rows.filter((r) => !r.current);

  const label = (r: AuthSessionRow) => r.deviceName || t(`sessions.platform.${r.platform}` as const);
  const detail = (r: AuthSessionRow) =>
    [
      t(`sessions.platform.${r.platform}` as const),
      t('sessions.lastUsed', { date: formatDate(r.lastUsedAt) }),
      r.ipAddress,
      r.impersonatedBy ? t('sessions.impersonated') : null,
    ]
      .filter(Boolean)
      .join(' · ');

  const confirmOne = (r: AuthSessionRow) =>
    showAlert(t('sessions.revoke'), t('sessions.revokeConfirm', { device: label(r) }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('sessions.revoke'), style: 'destructive', onPress: () => revoke.mutate(r.id) },
    ]);

  const confirmOthers = () =>
    showAlert(t('sessions.revokeOthers'), t('sessions.revokeOthersConfirm', { n: others.length }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('sessions.revokeOthers'), style: 'destructive', onPress: () => revoke.mutate('others') },
    ]);

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Section title={t('sessions.thisDevice')}>
        {current.map((r) => (
          <Row key={r.id} icon={PLATFORM_ICON[r.platform]} iconColor={c.green} title={label(r)} subtitle={detail(r)} />
        ))}
        {current.length === 0 ? <Row title={t('sessions.oldToken')} /> : null}
      </Section>

      <Section title={t('sessions.otherDevices')} footer={others.length ? t('sessions.tapToRevoke') : t('sessions.noOthers')}>
        {others.map((r) => (
          <Row
            key={r.id}
            icon={PLATFORM_ICON[r.platform]}
            iconColor={c.gray}
            title={label(r)}
            subtitle={detail(r)}
            onPress={() => confirmOne(r)}
          />
        ))}
      </Section>

      {others.length > 1 ? (
        <Section>
          <Row destructive title={t('sessions.revokeOthers')} onPress={confirmOthers} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}
