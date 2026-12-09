import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import {
  InterbankDetailRow,
  InterbankStatusBadge,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import {
  getInterbankTransferDetails,
  runBeftnBatchSimulation,
} from '../../../services/interbank';
import type {
  InterbankProviderLog,
  InterbankTransfer,
  InterbankTransferEvent,
} from '../../../types/interbank';
import { formatBDT, formatDateTime } from '../../../utils/format';

/**
 * Screen 10b: Interbank Transfer Status Tracking & Event Timeline.
 */
export default function InterbankTransferDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [transfer, setTransfer] = useState<InterbankTransfer | null>(null);
  const [events, setEvents] = useState<InterbankTransferEvent[]>([]);
  const [logs, setLogs] = useState<InterbankProviderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulatingBatch, setSimulatingBatch] = useState(false);

  const reload = useCallback(async () => {
    if (!id) {
      setError('Transfer ID missing.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await getInterbankTransferDetails(id);
    setLoading(false);
    if (res.errorMessage || !res.transfer) {
      setError(res.errorMessage ?? 'Transfer not found.');
      return;
    }
    setTransfer(res.transfer);
    setEvents(res.events);
    setLogs(res.providerLogs);
  }, [id]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function handleSimulateBeftnBatch() {
    if (!transfer?.batch_id) return;
    setSimulatingBatch(true);
    const res = await runBeftnBatchSimulation(transfer.batch_id);
    setSimulatingBatch(false);
    if (res.errorMessage) {
      setError(res.errorMessage);
      return;
    }
    reload();
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Status Tracking"
        subtitle={transfer?.reference}
        rightLabel="Refresh"
        onPressRight={reload}
      />

      {loading ? (
        <View style={styles.center}>
          <LoadingState label="Loading transfer timeline…" />
        </View>
      ) : error || !transfer ? (
        <View style={styles.center}>
          <ErrorState
            title="Transfer unavailable"
            message={error ?? 'Could not load interbank transfer.'}
            onRetry={reload}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <SimulatedRailBanner rail={transfer.rail} />

          <Card style={styles.heroCard}>
            <View style={styles.heroBadges}>
              <Badge label={transfer.rail} variant="primary" />
              <InterbankStatusBadge status={transfer.status} />
            </View>
            <Text style={styles.heroAmount}>{formatBDT(transfer.transfer_amount)}</Text>
            <Text style={styles.heroRecipient}>
              to {transfer.recipient_name} • {transfer.interbank_banks?.short_name ?? ''}
            </Text>
          </Card>

          {transfer.rail === 'BEFTN' && transfer.status === 'pending' && transfer.batch_id && (
            <Button
              title="Simulate BEFTN Batch Settlement Now"
              onPress={handleSimulateBeftnBatch}
              loading={simulatingBatch}
              variant="outline"
            />
          )}

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>Transfer Summary</Text>
            <InterbankDetailRow label="Reference" value={transfer.reference} mono />
            <InterbankDetailRow label="Recipient Account" value={transfer.recipient_account_number} mono />
            <InterbankDetailRow label="Routing Number" value={transfer.routing_number} mono />
            <InterbankDetailRow label="Principal" value={formatBDT(transfer.transfer_amount)} />
            <InterbankDetailRow
              label="Fee + VAT"
              value={`${formatBDT(transfer.fee_amount)} + ${formatBDT(transfer.vat_amount)}`}
            />
            <InterbankDetailRow label="Total Debit" value={formatBDT(transfer.total_debit_amount)} />
            <InterbankDetailRow label="Purpose" value={transfer.purpose} />
            <InterbankDetailRow label="Adapter" value={transfer.provider_name} />
            {transfer.failure_reason && (
              <InterbankDetailRow
                label="Failure / Reason"
                value={transfer.failure_reason}
                valueColor={colors.error}
              />
            )}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>Immutable Event Timeline</Text>
            {events.map((ev, idx) => (
              <View key={ev.id} style={styles.eventItem}>
                <View style={styles.timelineCol}>
                  <View style={styles.dot} />
                  {idx < events.length - 1 && <View style={styles.line} />}
                </View>
                <View style={styles.eventBody}>
                  <View style={styles.eventHead}>
                    <Text style={styles.eventType}>{ev.new_status.toUpperCase()}</Text>
                    <Text style={styles.eventTime}>{formatDateTime(ev.created_at)}</Text>
                  </View>
                  <Text style={styles.eventMsg}>{ev.message}</Text>
                </View>
              </View>
            ))}
          </Card>

          {logs.length > 0 && (
            <Card style={styles.card}>
              <Text style={styles.sectionTitle}>Provider Adapter Logs</Text>
              {logs.map((l) => (
                <View key={l.id} style={styles.logRow}>
                  <Text style={styles.logOp}>
                    {l.adapter_name} • {l.operation} ({l.status_code})
                  </Text>
                  <Text style={styles.logTime}>
                    {l.latency_ms}ms • {formatDateTime(l.created_at)}
                  </Text>
                </View>
              ))}
            </Card>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  heroCard: { padding: spacing.lg, alignItems: 'center', gap: 6 },
  heroBadges: { flexDirection: 'row', gap: 8 },
  heroAmount: { fontSize: 28, fontWeight: '800', color: colors.textPrimary, marginTop: 4 },
  heroRecipient: { fontSize: 13, color: colors.textSecondary },
  card: { padding: spacing.base, gap: spacing.xs },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  eventItem: { flexDirection: 'row', gap: spacing.sm },
  timelineCol: { alignItems: 'center', width: 16 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 4 },
  line: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
  eventBody: { flex: 1, paddingBottom: spacing.md },
  eventHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eventType: { fontSize: 12, fontWeight: '800', color: colors.primary },
  eventTime: { fontSize: 11, color: colors.textTertiary },
  eventMsg: { fontSize: 13, color: colors.textPrimary, marginTop: 2, lineHeight: 18 },
  logRow: {
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  logOp: { fontSize: 12, fontWeight: '700', color: colors.textPrimary, fontFamily: 'monospace' },
  logTime: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
});
