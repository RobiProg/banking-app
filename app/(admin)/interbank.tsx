import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeader } from '../../components/common/ScreenHeader';
import { LoadingState } from '../../components/common/LoadingState';
import { ErrorState } from '../../components/common/ErrorState';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import {
  InterbankStatusBadge,
  SimulatedRailBanner,
} from '../../components/interbank/InterbankPrimitives';
import { colors } from '../../constants/colors';
import { radius, spacing } from '../../constants/layout';
import {
  listInterbankBatches,
  listInterbankLedgerAccounts,
  listInterbankReconciliations,
  listMyInterbankTransfers,
  runBeftnBatchSimulation,
  runInterbankReconciliation,
  simulateTransferReversal,
} from '../../services/interbank';
import type {
  InterbankBatch,
  InterbankLedgerAccount,
  InterbankReconciliation,
  InterbankTransfer,
} from '../../types/interbank';
import { formatBDT, formatDateTime } from '../../utils/format';

type Tab = 'transfers' | 'batches' | 'ledger';

/**
 * Admin Interbank Operations Console:
 * - Monitor all simulated RTGS / NPSB / BEFTN transfers
 * - Process queued BEFTN clearing batches
 * - Execute post-settlement reversals (`successful` -> `reversed` with atomic refund)
 * - Inspect double-entry ledger accounts & run reconciliation checks
 */
export default function AdminInterbankConsoleScreen() {
  const [tab, setTab] = useState<Tab>('transfers');
  const [transfers, setTransfers] = useState<InterbankTransfer[]>([]);
  const [batches, setBatches] = useState<InterbankBatch[]>([]);
  const [ledgerAccounts, setLedgerAccounts] = useState<InterbankLedgerAccount[]>([]);
  const [recons, setRecons] = useState<InterbankReconciliation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmReverseTarget, setConfirmReverseTarget] = useState<InterbankTransfer | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [txRes, bRes, lRes, rRes] = await Promise.all([
      listMyInterbankTransfers({ limit: 100 }),
      listInterbankBatches(30),
      listInterbankLedgerAccounts(),
      listInterbankReconciliations(15),
    ]);
    setLoading(false);

    const firstErr = txRes.errorMessage || bRes.errorMessage || lRes.errorMessage || rRes.errorMessage;
    if (firstErr) {
      setError(firstErr);
      return;
    }

    setTransfers(txRes.data ?? []);
    setBatches(bRes.data ?? []);
    setLedgerAccounts(lRes.data ?? []);
    setRecons(rRes.data ?? []);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  async function handleProcessBatch(batchId: string) {
    setBusyId(batchId);
    const res = await runBeftnBatchSimulation(batchId);
    setBusyId(null);
    if (res.errorMessage || !res.data) {
      Alert.alert('Batch Failed', res.errorMessage ?? 'Could not process BEFTN batch.');
      return;
    }
    Alert.alert(
      'BEFTN Batch Processed',
      `Batch ${res.data.batch_number}: ${res.data.settled_count} settled, ${res.data.failed_or_returned_count} returned/failed.`,
    );
    reload();
  }

  async function handleReconcileAll() {
    setBusyId('reconcile');
    const res = await runInterbankReconciliation('ALL');
    setBusyId(null);
    if (res.errorMessage || !res.data) {
      Alert.alert('Reconciliation Error', res.errorMessage ?? 'Failed to reconcile.');
      return;
    }
    Alert.alert(
      `Reconciliation: ${res.data.status.toUpperCase()}`,
      `Discrepancy: ${formatBDT(res.data.discrepancy_amount)}\nSettled: ${formatBDT(res.data.settled_total)}\nPending: ${formatBDT(res.data.pending_total)}\nFees: ${formatBDT(res.data.fee_total)}`,
    );
    reload();
  }

  async function handleConfirmReverse() {
    if (!confirmReverseTarget) return;
    setBusyId(confirmReverseTarget.id);
    const res = await simulateTransferReversal(
      confirmReverseTarget.id,
      'Admin post-settlement reversal simulation',
    );
    setBusyId(null);
    setConfirmReverseTarget(null);
    if (res.errorMessage) {
      Alert.alert('Reversal Failed', res.errorMessage);
      return;
    }
    Alert.alert('Transfer Reversed', 'Sender SmartBank account has been refunded atomically.');
    reload();
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Interbank Clearing"
        subtitle="Admin Simulation, Batches & Reconciliation"
        rightLabel="Refresh"
        onPressRight={reload}
      />

      <View style={styles.topWrap}>
        <SimulatedRailBanner />
        <View style={styles.tabRow}>
          {(
            [
              { key: 'transfers', label: `Transfers (${transfers.length})` },
              { key: 'batches', label: `BEFTN Batches (${batches.length})` },
              { key: 'ledger', label: 'Ledger & Recon' },
            ] as { key: Tab; label: string }[]
          ).map((t) => {
            const active = tab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <LoadingState label="Loading interbank operations…" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <ErrorState title="Unable to load console" message={error} onRetry={reload} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {tab === 'transfers' &&
            transfers.map((t) => (
              <Card key={t.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowLeft}>
                    <Badge label={t.rail} variant="primary" />
                    <InterbankStatusBadge status={t.status} />
                  </View>
                  <Text style={styles.amount}>{formatBDT(t.total_debit_amount)}</Text>
                </View>
                <Text style={styles.title}>
                  {t.recipient_name} • {t.interbank_banks?.short_name ?? 'External'}
                </Text>
                <Text style={styles.meta}>
                  {t.reference} • Principal {formatBDT(t.transfer_amount)} (Fee{' '}
                  {formatBDT(Number(t.fee_amount) + Number(t.vat_amount))})
                </Text>
                <Text style={styles.meta}>{formatDateTime(t.created_at)}</Text>
                {t.status === 'successful' && (
                  <Button
                    title="Simulate Reversal & Refund"
                    variant="outline"
                    size="sm"
                    loading={busyId === t.id}
                    onPress={() => setConfirmReverseTarget(t)}
                  />
                )}
              </Card>
            ))}

          {tab === 'batches' &&
            batches.map((b) => (
              <Card key={b.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>{b.batch_number}</Text>
                  <Badge
                    label={b.status.toUpperCase()}
                    variant={b.status === 'completed' ? 'success' : b.status === 'open' ? 'warning' : 'primary'}
                  />
                </View>
                <Text style={styles.meta}>
                  Count: {b.total_count} • Principal: {formatBDT(b.total_amount)} • Fees:{' '}
                  {formatBDT(b.total_fees)}
                </Text>
                <Text style={styles.meta}>Created: {formatDateTime(b.created_at)}</Text>
                {b.status === 'open' && (
                  <Button
                    title="Process BEFTN Clearing Batch"
                    onPress={() => handleProcessBatch(b.id)}
                    loading={busyId === b.id}
                    size="sm"
                  />
                )}
              </Card>
            ))}

          {tab === 'ledger' && (
            <>
              <Button
                title="Run Double-Entry Reconciliation Check"
                onPress={handleReconcileAll}
                loading={busyId === 'reconcile'}
                size="md"
              />

              <Text style={styles.sectionTitle}>Double-Entry Chart of Accounts</Text>
              {ledgerAccounts.map((acc) => (
                <Card key={acc.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.title}>{acc.code}</Text>
                    <Text style={styles.amount}>{formatBDT(acc.balance)}</Text>
                  </View>
                  <Text style={styles.meta}>
                    {acc.name} ({acc.account_category}, {acc.normal_side}-normal)
                  </Text>
                  <Text style={styles.meta}>
                    Debits: {formatBDT(acc.debit_total)} • Credits: {formatBDT(acc.credit_total)}
                  </Text>
                </Card>
              ))}

              <Text style={styles.sectionTitle}>Recent Reconciliations</Text>
              {recons.map((r) => (
                <Card key={r.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.title}>
                      {r.rail} • {r.reconciliation_date}
                    </Text>
                    <Badge
                      label={r.status.toUpperCase()}
                      variant={r.status === 'balanced' ? 'success' : 'error'}
                    />
                  </View>
                  <Text style={styles.meta}>
                    Settled: {formatBDT(r.settled_total)} • Pending: {formatBDT(r.pending_total)} • Discrepancy:{' '}
                    {formatBDT(r.discrepancy_amount)}
                  </Text>
                  {r.notes ? <Text style={styles.meta}>{r.notes}</Text> : null}
                </Card>
              ))}
            </>
          )}
        </ScrollView>
      )}

      <ConfirmDialog
        visible={!!confirmReverseTarget}
        title="Reverse settled transfer?"
        message={`Reverse ${confirmReverseTarget?.reference ?? ''} and refund ${formatBDT(confirmReverseTarget?.total_debit_amount)} back to the sender's SmartBank account?`}
        confirmLabel="Reverse & Refund"
        destructive
        loading={!!busyId}
        onConfirm={handleConfirmReverse}
        onCancel={() => setConfirmReverseTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  topWrap: { padding: spacing.base, gap: spacing.sm, paddingBottom: spacing.xs },
  tabRow: { flexDirection: 'row', gap: spacing.xs },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  tabTextActive: { color: colors.textOnPrimary },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.sm },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.sm },
  card: { padding: spacing.base, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowLeft: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  title: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  amount: { fontSize: 15, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  meta: { fontSize: 12, color: colors.textSecondary },
});
