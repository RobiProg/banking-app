import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { SimulatedRailBanner } from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { executeSimulatedTransferWorkflow } from '../../../services/interbank';
import { formatBDT } from '../../../utils/format';
import { useInterbankDraft } from './_context';

/**
 * Screen 8: Processing Screen.
 * Executes the rail-specific simulated workflow:
 * - RTGS: individual gross settlement
 * - NPSB: near-real-time interbank switch
 * - BEFTN: queued batch acknowledgment
 */
export default function InterbankProcessingScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();
  const transfer = draft.initiatedTransfer;

  const [stageText, setStageText] = useState('Initializing simulated rail workflow…');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const startedRef = useRef(false);

  async function runWorkflow() {
    if (!transfer) return;
    setErrorMsg(null);
    const res = await executeSimulatedTransferWorkflow(transfer, {
      forcedOutcome: draft.forcedOutcome ?? undefined,
      onProgress: (label) => setStageText(label),
    });

    if (res.errorMessage || !res.data) {
      setErrorMsg(res.errorMessage ?? 'Simulation processing encountered an error.');
      return;
    }

    patchDraft({ finalTransfer: res.data });
    router.replace(ROUTES.interbankReceipt);
  }

  useEffect(() => {
    if (!transfer || startedRef.current) return;
    startedRef.current = true;
    runWorkflow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transfer?.id]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Processing Transfer"
        subtitle={transfer ? `${transfer.rail} Simulation` : undefined}
        showBack={false}
      />

      <View style={styles.body}>
        <SimulatedRailBanner rail={transfer?.rail} />

        <Card style={styles.card}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.title}>
            {transfer?.rail === 'BEFTN'
              ? 'Queuing BEFTN Batch Instruction'
              : `Running Simulated ${transfer?.rail ?? ''} Rail`}
          </Text>
          <Text style={styles.stage}>{stageText}</Text>

          {transfer && (
            <View style={styles.metaBox}>
              <Badge label={`Ref: ${transfer.reference}`} variant="primary" />
              <Text style={styles.amountText}>{formatBDT(transfer.transfer_amount)}</Text>
              <Text style={styles.recipientText}>
                to {transfer.recipient_name} ({transfer.recipient_account_number})
              </Text>
            </View>
          )}
        </Card>

        {errorMsg && (
          <View style={styles.errBox}>
            <Text style={styles.errText}>{errorMsg}</Text>
            <Button title="View Status in History" onPress={() => router.replace(ROUTES.interbankHistory)} />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, padding: spacing.base, justifyContent: 'center', gap: spacing.base },
  card: { padding: spacing.xl, alignItems: 'center', gap: spacing.md },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  stage: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  metaBox: { alignItems: 'center', gap: 6, marginTop: spacing.xs },
  amountText: { fontSize: 24, fontWeight: '800', color: colors.textPrimary },
  recipientText: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  errBox: { gap: spacing.sm },
  errText: { fontSize: 13, color: colors.error, textAlign: 'center', fontWeight: '600' },
});
