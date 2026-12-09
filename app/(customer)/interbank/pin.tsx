import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { FormErrorBanner } from '../../../components/auth/FormErrorBanner';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { TextInput } from '../../../components/ui/TextInput';
import {
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import {
  checkHasInterbankPin,
  generateInterbankIdempotencyKey,
  initiateInterbankTransfer,
  setInterbankPin,
} from '../../../services/interbank';
import { formatBDT } from '../../../utils/format';
import { useInterbankDraft } from './_context';

/**
 * Screen 7: PIN Confirmation.
 * - First-time users set a 4-6 digit Interbank PIN stored hashed server-side (`ib_set_pin`).
 * - Returning users enter their Interbank PIN verified server-side (`ib_initiate_transfer`).
 */
export default function InterbankPinScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();

  const [checkingPin, setCheckingPin] = useState(true);
  const [hasPin, setHasPin] = useState<boolean>(false);

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    checkHasInterbankPin().then((res) => {
      if (cancelled) return;
      setCheckingPin(false);
      if (res.errorMessage) {
        setError(res.errorMessage);
      } else {
        setHasPin(Boolean(res.data));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!draft.rail || !draft.bank || !draft.verification || !draft.quote) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenHeader title="PIN Confirmation" />
        <View style={styles.center}>
          <ErrorState
            title="Session incomplete"
            message="Please review your transfer details first."
            onRetry={() => router.replace(ROUTES.interbank)}
            retryLabel="Start over"
          />
        </View>
      </SafeAreaView>
    );
  }

  async function handleAuthorize() {
    if (!draft.rail || !draft.bank || !draft.verification || !draft.quote) return;
    setError(null);

    const cleanPin = pin.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setError('PIN must be 4 to 6 numeric digits.');
      return;
    }

    if (!hasPin) {
      if (cleanPin !== confirmPin.trim()) {
        setError('PIN and confirmation PIN do not match.');
        return;
      }
    }

    setSubmitting(true);

    if (!hasPin) {
      const setupRes = await setInterbankPin(cleanPin);
      if (setupRes.errorMessage) {
        setSubmitting(false);
        setError(setupRes.errorMessage);
        return;
      }
      setHasPin(true);
    }

    const idemKey = draft.idempotencyKey || generateInterbankIdempotencyKey();
    const res = await initiateInterbankTransfer({
      bankId: draft.bank.id,
      recipientAccountNumber: draft.verification.account_number,
      rail: draft.rail,
      amount: draft.quote.transfer_amount,
      purpose: draft.purpose,
      pin: cleanPin,
      idempotencyKey: idemKey,
    });

    setSubmitting(false);

    if (res.errorMessage || !res.data) {
      setError(res.errorMessage ?? 'Could not authorize interbank transfer.');
      return;
    }

    patchDraft({
      idempotencyKey: idemKey,
      initiatedTransfer: res.data,
      finalTransfer: null,
    });
    router.replace(ROUTES.interbankProcessing);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title={hasPin ? 'PIN Confirmation' : 'Set Interbank PIN'}
        subtitle="Server-side authorization"
      />

      {checkingPin ? (
        <View style={styles.center}>
          <LoadingState label="Checking security PIN status…" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <InterbankStepBar step={7} />
          <SimulatedRailBanner rail={draft.rail} />

          {error && <FormErrorBanner message={error} />}

          <Card variant="surface" style={styles.summaryCard}>
            <View style={styles.iconCircle}>
              <Icon name="lock" size={24} color={colors.primary} />
            </View>
            <Text style={styles.summaryTitle}>
              {hasPin ? 'Authorize Interbank Transfer' : 'First-Time Interbank PIN Setup'}
            </Text>
            <Text style={styles.summaryDesc}>
              {hasPin
                ? `Enter your 4–6 digit Interbank PIN to debit ${formatBDT(draft.quote.total_debit_amount)} and submit this ${draft.rail} transfer.`
                : `Create a 4–6 digit Interbank Security PIN. It will be hashed server-side and used to authorize ${formatBDT(draft.quote.total_debit_amount)}.`}
            </Text>
          </Card>

          <TextInput
            label={hasPin ? 'Interbank PIN' : 'Create 4–6 digit Interbank PIN'}
            placeholder="••••"
            value={pin}
            onChangeText={(v) => {
              setPin(v.replace(/[^\d]/g, ''));
              setError(null);
            }}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            leftIcon="lock"
            autoFocus
          />

          {!hasPin && (
            <TextInput
              label="Confirm Interbank PIN"
              placeholder="••••"
              value={confirmPin}
              onChangeText={(v) => {
                setConfirmPin(v.replace(/[^\d]/g, ''));
                setError(null);
              }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              leftIcon="lock"
            />
          )}

          <Button
            title={hasPin ? 'Authorize & Submit Transfer' : 'Save PIN & Submit Transfer'}
            onPress={handleAuthorize}
            loading={submitting}
            disabled={pin.length < 4 || (!hasPin && confirmPin.length < 4)}
            size="lg"
          />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.base },
  summaryCard: { padding: spacing.lg, alignItems: 'center', gap: spacing.xs },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  summaryTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  summaryDesc: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
});
