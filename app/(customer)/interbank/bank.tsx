import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { LoadingState } from '../../../components/common/LoadingState';
import { ErrorState } from '../../../components/common/ErrorState';
import { EmptyState } from '../../../components/common/EmptyState';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { Badge } from '../../../components/ui/Badge';
import { TextInput } from '../../../components/ui/TextInput';
import {
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { listInterbankBanks } from '../../../services/interbank';
import type { InterbankBank } from '../../../types/interbank';
import { useInterbankDraft } from './_context';

/**
 * Screen 2: Destination Bank Selection.
 * Lists active fictional banks supporting the chosen transfer rail.
 */
export default function InterbankBankScreen() {
  const router = useRouter();
  const { draft, patchDraft } = useInterbankDraft();
  const rail = draft.rail ?? 'NPSB';

  const [banks, setBanks] = useState<InterbankBank[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  async function loadBanks() {
    setLoading(true);
    setError(null);
    const res = await listInterbankBanks(rail);
    setLoading(false);
    if (res.errorMessage) setError(res.errorMessage);
    else setBanks(res.data ?? []);
  }

  useEffect(() => {
    loadBanks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rail]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.short_name.toLowerCase().includes(q) ||
        b.bank_code.toLowerCase().includes(q) ||
        (b.swift_code && b.swift_code.toLowerCase().includes(q)),
    );
  }, [banks, search]);

  function handleSelectBank(bank: InterbankBank) {
    patchDraft({
      rail,
      bank,
      accountNumber: '',
      verification: null,
    });
    router.push(ROUTES.interbankAccountEntry);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Destination Bank" subtitle={`${rail} • Fictional External Banks`} />

      <View style={styles.topBlock}>
        <InterbankStepBar step={2} />
        <SimulatedRailBanner rail={rail} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search fictional bank name, code, or SWIFT…"
          leftIcon="search"
          rightIcon={search ? 'close' : undefined}
          onRightIconPress={() => setSearch('')}
          containerStyle={{ marginBottom: 0 }}
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <LoadingState label={`Loading ${rail}-enabled banks…`} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <ErrorState title="Unable to load banks" message={error} onRetry={loadBanks} />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.center}>
          <EmptyState
            title="No banks matched"
            message="Try clearing your search filter or choosing another rail."
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {filtered.map((bank) => (
            <Pressable
              key={bank.id}
              accessibilityRole="button"
              accessibilityLabel={`Select ${bank.name}`}
              onPress={() => handleSelectBank(bank)}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Card style={styles.bankCard}>
                <View style={styles.bankRow}>
                  <View style={styles.bankAvatar}>
                    <Text style={styles.bankCodeText}>{bank.bank_code.slice(0, 4)}</Text>
                  </View>
                  <View style={styles.bankInfo}>
                    <Text style={styles.bankName} numberOfLines={1}>
                      {bank.name}
                    </Text>
                    <Text style={styles.bankMeta}>
                      SWIFT: {bank.swift_code ?? '—'} • Routing Prefix: {bank.routing_prefix}
                    </Text>
                    <View style={styles.railPills}>
                      {bank.supports_npsb && <Badge label="NPSB" variant="primary" />}
                      {bank.supports_rtgs && <Badge label="RTGS" variant="warning" />}
                      {bank.supports_beftn && <Badge label="BEFTN" variant="success" />}
                    </View>
                  </View>
                  <Icon name="chevron-right" size={18} color={colors.textSecondary} />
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
  center: { flex: 1, padding: spacing.base, justifyContent: 'center' },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.sm },
  pressed: { opacity: 0.9 },
  bankCard: { padding: spacing.base },
  bankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bankAvatar: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primaryMuted,
  },
  bankCodeText: { fontSize: 11, fontWeight: '800', color: colors.primary },
  bankInfo: { flex: 1, gap: 3 },
  bankName: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  bankMeta: { fontSize: 12, color: colors.textSecondary },
  railPills: { flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' },
});
