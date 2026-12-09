import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { Badge } from '../../../components/ui/Badge';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { Button } from '../../../components/ui/Button';
import {
  InterbankStepBar,
  SimulatedRailBanner,
} from '../../../components/interbank/InterbankPrimitives';
import { colors } from '../../../constants/colors';
import { radius, spacing } from '../../../constants/layout';
import { ROUTES } from '../../../constants/routes';
import { formatBDT } from '../../../utils/format';
import {
  INTERBANK_RAIL_SPECS,
  type InterbankRail,
} from '../../../types/interbank';
import { useInterbankDraft } from './_context';

const RAIL_ORDER: InterbankRail[] = ['NPSB', 'RTGS', 'BEFTN'];

/**
 * Screen 1: Transfer Method Selection (RTGS / NPSB / BEFTN).
 */
export default function InterbankMethodScreen() {
  const router = useRouter();
  const { draft, patchDraft, resetDraft } = useInterbankDraft();

  function handleSelectRail(rail: InterbankRail) {
    resetDraft();
    patchDraft({ rail });
    router.push(ROUTES.interbankBank);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Interbank Transfer"
        subtitle="Select simulated payment rail"
        rightLabel="History"
        onPressRight={() => router.push(ROUTES.interbankHistory)}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <InterbankStepBar step={1} />
        <SimulatedRailBanner />

        <View style={styles.sectionHeader}>
          <Text style={styles.heading}>Choose transfer method</Text>
          <Text style={styles.subheading}>
            Each rail simulates Bangladesh interbank clearing rules, BDT limits, and fee structures.
          </Text>
        </View>

        {RAIL_ORDER.map((railKey) => {
          const spec = INTERBANK_RAIL_SPECS[railKey];
          const selected = draft.rail === railKey;

          return (
            <Pressable
              key={railKey}
              accessibilityRole="button"
              accessibilityLabel={`Select ${spec.title} transfer method`}
              onPress={() => handleSelectRail(railKey)}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Card style={[styles.railCard, selected && styles.railCardSelected]}>
                <View style={styles.railTop}>
                  <View style={styles.railTitleRow}>
                    <View style={styles.railIcon}>
                      <Icon
                        name={railKey === 'NPSB' ? 'send' : railKey === 'RTGS' ? 'trending-up' : 'bank'}
                        size={20}
                        color={colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.railTitle}>{spec.title}</Text>
                      <Text style={styles.railFullName} numberOfLines={1}>
                        {spec.fullName}
                      </Text>
                    </View>
                  </View>
                  <Badge
                    label={spec.badge}
                    variant={railKey === 'NPSB' ? 'primary' : railKey === 'RTGS' ? 'warning' : 'success'}
                  />
                </View>

                <Text style={styles.railDesc}>{spec.description}</Text>

                <View style={styles.railMetaGrid}>
                  <View style={styles.metaItem}>
                    <Text style={styles.metaLabel}>Limit Range</Text>
                    <Text style={styles.metaValue}>
                      {formatBDT(spec.minAmount)} – {formatBDT(spec.maxAmount)}
                    </Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Text style={styles.metaLabel}>Fee + 15% VAT</Text>
                    <Text style={[styles.metaValue, spec.totalCharge === 0 && styles.freeVal]}>
                      {spec.totalCharge === 0
                        ? '৳0.00 (Free)'
                        : `${formatBDT(spec.fee)} + ${formatBDT(spec.vat)}`}
                    </Text>
                  </View>
                </View>

                <View style={styles.railFooter}>
                  <Text style={styles.etaText}>{spec.eta}</Text>
                  <Icon name="chevron-right" size={18} color={colors.primary} />
                </View>
              </Card>
            </Pressable>
          );
        })}

        <Button
          title="View Interbank History & Status"
          variant="outline"
          icon="history"
          onPress={() => router.push(ROUTES.interbankHistory)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.md },
  sectionHeader: { gap: 4 },
  heading: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  subheading: { fontSize: 13, color: colors.textSecondary, lineHeight: 19 },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  railCard: { padding: spacing.base, gap: spacing.sm },
  railCardSelected: { borderColor: colors.primary, backgroundColor: '#F7FAFF' },
  railTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  railTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  railIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  railFullName: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  railDesc: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  railMetaGrid: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    gap: spacing.md,
  },
  metaItem: { flex: 1 },
  metaLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  metaValue: { fontSize: 12, color: colors.textPrimary, fontWeight: '700', marginTop: 2 },
  freeVal: { color: colors.success },
  railFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  etaText: { fontSize: 12, color: colors.primary, fontWeight: '600', flex: 1 },
});
