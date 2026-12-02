import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { formatYmd, monthGrid, todayYmd } from '@/lib/dates';
import { Icon, icons } from './Icon';
import { Text } from './Text';
import { type, useColors } from './theme';

const MONTHS = {
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
};
const WEEKDAYS = {
  uz: ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'],
  ru: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
};

/**
 * Optional date row for grouped forms: shows the date (or `placeholder`) and
 * opens an inline month calendar, like the compact iOS date picker. Pure RN,
 * so it needs no native module. `value` is YYYY-MM-DD or null.
 */
export function DateField({
  label,
  value,
  onChange,
  locale,
  placeholder,
  clearLabel,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  locale: 'uz' | 'ru';
  placeholder: string;
  clearLabel: string;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const start = value ?? todayYmd();
  const [cursor, setCursor] = useState(() => ({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 }));
  const today = todayYmd();

  const shift = (delta: number) =>
    setCursor(({ y, m }) => {
      const d = new Date(y, m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatYmd(value) : placeholder}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          if (Platform.OS === 'ios') void Haptics.selectionAsync();
          setOpen((o) => !o);
        }}
      >
        {({ pressed }) => (
          <View style={[styles.row, pressed && { backgroundColor: c.fill }]}>
            <Text style={[type.body, { color: c.label, flex: 1 }]}>{label}</Text>
            <View style={[styles.chip, { backgroundColor: open ? c.fill : 'transparent' }]}>
              <Text style={[type.body, { color: value ? (open ? c.tint : c.label) : c.tint, fontVariant: ['tabular-nums'] }]}>
                {value ? formatYmd(value) : placeholder}
              </Text>
            </View>
          </View>
        )}
      </Pressable>

      {open ? (
        <View style={styles.calendar}>
          <View style={styles.monthHead}>
            <Text style={[type.headline, { color: c.label, flex: 1 }]}>
              {MONTHS[locale][cursor.m]} {cursor.y}
            </Text>
            <Pressable onPress={() => shift(-1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="‹">
              <Icon name={icons.back} size={18} color={c.tint} weight="semibold" />
            </Pressable>
            <Pressable onPress={() => shift(1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="›" style={{ marginLeft: 24 }}>
              <Icon name={icons.chevron} size={18} color={c.tint} weight="semibold" />
            </Pressable>
          </View>
          <View style={styles.week}>
            {WEEKDAYS[locale].map((w) => (
              <Text key={w} style={[type.caption, styles.cellText, { color: c.tertiaryLabel }]}>
                {w}
              </Text>
            ))}
          </View>
          {monthGrid(cursor.y, cursor.m).map((week, i) => (
            <View key={i} style={styles.week}>
              {week.map((day, j) => {
                if (!day) return <View key={j} style={styles.cell} />;
                const selected = day === value;
                const isToday = day === today;
                return (
                  <Pressable
                    key={day}
                    style={styles.cell}
                    accessibilityRole="button"
                    accessibilityLabel={formatYmd(day)}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onChange(day);
                      setOpen(false);
                    }}
                  >
                    <View style={[styles.dot, selected && { backgroundColor: c.tint }]}>
                      <Text
                        style={[
                          type.body,
                          {
                            color: selected ? '#FFFFFF' : isToday ? c.tint : c.label,
                            fontWeight: selected || isToday ? '600' : '400',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}
                      >
                        {Number(day.slice(8))}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
          {value ? (
            <Pressable
              onPress={() => {
                onChange(null);
                setOpen(false);
              }}
              accessibilityRole="button"
              style={styles.clear}
            >
              <Text style={[type.body, { color: c.red }]}>{clearLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, gap: 12 },
  chip: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  calendar: { paddingHorizontal: 12, paddingBottom: 10 },
  monthHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 10 },
  week: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 44 },
  cellText: { flex: 1, textAlign: 'center', paddingVertical: 4, fontWeight: '600' },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  clear: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
});
