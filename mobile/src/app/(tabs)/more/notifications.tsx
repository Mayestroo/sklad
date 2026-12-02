import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { errorText, useSession } from '@/lib/session';
import { PushUnavailableError, remotePushSupported, requestPushPermission } from '@/lib/push-native';
import { offeredEvents, type PushEvent, type PushPrefs } from '@/lib/push-prefs';
import { pushKey, syncPush, usePushState, writePushPrefs } from '@/features/push';
import { ErrorState, IosSwitch, Loading } from '@/ui/Bits';
import { showAlert } from '@/ui/Dialog';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { useColors } from '@/ui/theme';

/**
 * Notifications on this phone: one main switch (asks the system permission the
 * first time) and a switch per kind the user may receive.
 */
export default function NotificationSettings() {
  const c = useColors();
  const { t, user, locale, can } = useSession();
  const qc = useQueryClient();
  const q = usePushState(user?.id);
  const offered = user ? offeredEvents(user, can) : [];

  const save = useMutation({
    mutationFn: async (next: PushPrefs) => {
      if (!user) return;
      if (next.enabled) {
        const permission = await requestPushPermission();
        if (permission !== 'granted') throw new PermissionError(permission === 'blocked');
      }
      await writePushPrefs(user.id, next);
      await syncPush({ userId: user.id, locale, offered });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: pushKey(user?.id ?? '') }),
    onError: (err) => {
      if (err instanceof PermissionError) {
        showAlert(t('push.deniedTitle'), t('push.denied'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('push.openSettings'), onPress: () => void Linking.openSettings() },
        ]);
      } else if (err instanceof PushUnavailableError) {
        showAlert(t('push.unavailableTitle'), t(err.reason === 'expoGo' ? 'push.expoGo' : 'push.noProject'));
      } else {
        showAlert(t('common.error'), errorText(err, t));
      }
    },
  });

  if (!remotePushSupported) {
    return (
      <GroupedScreen>
        <Section footer={t('push.expoGo')}>
          <Row icon={icons.bell} iconColor={c.gray} title={t('push.main')} trailing={<IosSwitch value={false} disabled />} />
        </Section>
      </GroupedScreen>
    );
  }

  if (q.isPending) return <Loading />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const { prefs, permission } = q.data;
  const on = prefs.enabled && permission === 'granted';
  const toggleEvent = (e: PushEvent, value: boolean) =>
    save.mutate({ ...prefs, muted: value ? prefs.muted.filter((m) => m !== e) : [...prefs.muted, e] });

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Section footer={permission === 'blocked' ? t('push.blocked') : t('push.footer')}>
        <Row
          icon={icons.bell}
          iconColor={c.red}
          title={t('push.main')}
          trailing={
            <IosSwitch
              value={on}
              disabled={save.isPending}
              onValueChange={(value) => save.mutate({ ...prefs, enabled: value })}
            />
          }
        />
        {permission === 'blocked' ? (
          <Row title={t('push.openSettings')} tint onPress={() => void Linking.openSettings()} />
        ) : null}
      </Section>

      {on && offered.length ? (
        <Section title={t('push.kinds')}>
          {offered.map((e) => (
            <Row
              key={e}
              title={t(`push.event.${e}`)}
              subtitle={t(`push.eventHint.${e}`)}
              trailing={
                <IosSwitch
                  value={!prefs.muted.includes(e)}
                  disabled={save.isPending}
                  onValueChange={(value) => toggleEvent(e, value)}
                />
              }
            />
          ))}
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

class PermissionError extends Error {
  constructor(readonly blocked: boolean) {
    super('permission');
  }
}
