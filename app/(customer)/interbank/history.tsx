import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { EmptyState } from '../../../components/common/EmptyState';
import { Card } from '../../../components/ui/Card';
import { TextInput } from '../../../components/ui/TextInput';
import { Badge } from '../../../components/ui/Badge';
import {
  InterbankStatusBadge,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import { ROUTES, interbankTransferDetailsPath } from '../../../constants/routes';
import { listMyInterbankTransfers } from '../../../services/interbank';
import type {
  InterbankRail,
  InterbankTransfer,
  InterbankTransferStatus,
} from '../../../types/interbank';
import { formatBDT, formatDateTime } from '../../../utils/format';

const RAIL_FILTERS: { key: InterbankRail | 'all'; label: string }[] = [
  { key: 'all', label: 'All Rails' },
  { key: 'NPSB', label: 'NPSB' },
  { key: 'RTGS', label: 'RTGS' },
  { key: 'BEFTN', label: 'BEFTN' },
];

const STATUS_FILTERS: { key: InterbankTransferStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All Status' },
  { key: 'pending', label: 'Pending' },
  { key: 'processing', label: 'Processing' },
  { key: 'successful', label: 'Successful' },
  { key: 'failed', label: 'Failed' },
  { key: 'returned', label: 'Returned' },
  { key: 'reversed', label: 'Reversed' },
];

/**
 * Screen 10: Interbank Transfer History and Status Tracking.
 */
export default function InterbankHistoryScreen() {
  const router = useRouter();
  const [railFilter, setRailFilter] = useState<InterbankRail | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<InterbankTransferStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<InterbankTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listMyInterbankTransfers({
      rail: railFilter === 'all' ? undefined : railFilter,
      status: statusFilter === 'all' ? undefined : statusFilter,
      search: search.trim() || undefined,
    });
    setLoading(false);
    if (res.errorMessage) setError(res.errorMessage);
    else setItems(res.data ?? []);
  }, [railFilter, statusFilter, search]);

  useEffect(() => {
    reload();
  }, [reload]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Interbank History"
        subtitle="Simulated RTGS · NPSB · BEFTN ledger"
        rightLabel="New"
        onPressRight={() => router.push(ROUTES.interbank)}
      />

      <View style={styles.topBlock}>
        <SimulatedRailBanner />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search reference, recipient, or account…"
          leftIcon="search"
          rightIcon={search ? 'close' : undefined}
          onRightIconPress={() => setSearch('')}
          containerStyle={{ marginBottom: 0 }}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {RAIL_FILTERS.map((f) => {
            const active = railFilter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setRailFilter(f.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setStatusFilter(f.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.center}>
          <LoadingState label="Loading interbank transfers…" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <ErrorState title="Could not load history" message={error} onRetry={reload} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.center}>
          <EmptyState
            title="No interbank transfers"
            message="Start a simulated RTGS, NPSB, or BEFTN transfer to track clearing status here."
            ctaLabel="New Interbank Transfer"
            onPressCta={() => router.push(ROUTES.interbank)}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {items.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              onPress={() => router.push(interbankTransferDetailsPath(t.id) as any)}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Card style={styles.itemCard}>
                <View style={styles.itemTop}>
                  <View style={styles.badgesRow}>
                    <Badge label={t.rail} variant="primary" />
                    <InterbankStatusBadge status={t.status} />
                  </View>
                  <Text style={styles.amount}>{formatBDT(t.transfer_amount)}</Text>
                </View>

                <Text style={styles.recipient} numberOfLines={1}>
                  {t.recipient_name}
                </Text>
                <Text style={styles.bankLine} numberOfLines={1}>
                  {t.interbank_banks?.short_name ?? 'External Bank'} • {t.recipient_account_number}
                </Text>

                <View style={styles.itemBottom}>
                  <Text style={styles.refText}>{t.reference}</Text>
                  <Text style={styles.dateText}>{formatDateTime(t.created_at)}</Text>
                </View>
              </Card>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  topBlock: { padding: spacing.base, gap: spacing.sm, paddingBottom: spacing.xs },
  chipRow: { gap: spacing.xs, paddingVertical: 2 },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  chipTextActive: { color: colors.textOnPrimary },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  list: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.sm },
  pressed: { opacity: 0.9 },
  itemCard: { padding: spacing.base, gap: 4 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgesRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  amount: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  recipient: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
  bankLine: { fontSize: 12, color: colors.textSecondary },
  itemBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  refText: { fontSize: 11, fontFamily: 'monospace', color: colors.primary, fontWeight: '700' },
  dateText: { fontSize: 11, color: colors.textTertiary },
});
