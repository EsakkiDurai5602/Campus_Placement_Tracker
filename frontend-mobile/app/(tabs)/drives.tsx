import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { PaginationFooter } from '../../src/components/PaginationFooter';
import { mobileApiRequest } from '../../src/services/apiClient';
import type { PlacementDrive } from '../../src/types/domain';

const DEPARTMENTS = ['ALL', 'CSE', 'ECE', 'IT', 'EEE', 'MECH'] as const;

export default function MobileDrivesScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [drives, setDrives] = useState<PlacementDrive[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  const loadDrives = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setNextCursor(undefined);
    setError(null);
    try {
      if (isOnline && idToken) {
        const res = await mobileApiRequest<PlacementDrive[]>('/drives?limit=40', { token: idToken });
        await store.saveDrives(user.userId, res.data, new Date().toISOString());
        setDrives(res.data);
        setNextCursor(res.meta.nextCursor);
      } else {
        setDrives(await store.getCachedDrives(user.userId));
      }
    } catch {
      setDrives(await store.getCachedDrives(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, isOnline, idToken, store]);

  const loadMoreDrives = useCallback(async () => {
    if (!user || !idToken || !isOnline || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '40', cursor: nextCursor });
      const res = await mobileApiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, {
        token: idToken
      });
      await store.saveDrives(user.userId, res.data, new Date().toISOString());
      setDrives((current) => {
        const existing = new Set(current.map((drive) => drive.driveId));
        return [...current, ...res.data.filter((drive) => !existing.has(drive.driveId))];
      });
      setNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load more drives.');
    } finally {
      setLoadingMore(false);
    }
  }, [user, idToken, isOnline, nextCursor, loadingMore, store]);

  useEffect(() => {
    void loadDrives();
  }, [loadDrives]);

  const filteredDrives = useMemo(() => {
    const q = query.trim().toLowerCase();
    return drives.filter((d) => {
      const matchesQuery =
        !q ||
        d.companyName.toLowerCase().includes(q) ||
        d.roleTitle.toLowerCase().includes(q) ||
        d.locations.some((loc) => loc.toLowerCase().includes(q));
      const matchesDept =
        selectedDept === 'ALL' || d.eligibility.allowedDepartments.includes(selectedDept);
      return matchesQuery && matchesDept;
    });
  }, [drives, query, selectedDept]);

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadDrives} />
      {error && <Text style={styles.errorText}>{error}</Text>}

      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={18} color="#64748b" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search company, role, or city..."
          placeholderTextColor="#94a3b8"
          value={query}
          onChangeText={setQuery}
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#94a3b8" />
          </Pressable>
        )}
      </View>

      <View style={styles.chipsContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsWrap}
        >
          {DEPARTMENTS.map((dept) => {
            const active = selectedDept === dept;
            return (
              <Pressable
                key={dept}
                onPress={() => setSelectedDept(dept)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {dept === 'ALL' ? 'All Depts' : dept}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={filteredDrives}
        keyExtractor={(item) => item.driveId}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadDrives} tintColor="#4f46e5" />}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="briefcase-outline" size={38} color="#94a3b8" />
            <Text style={styles.emptyTitle}>No placement drives found</Text>
            <Text style={styles.emptySub}>Pull down to refresh or adjust your search filters.</Text>
          </View>
        }
        ListFooterComponent={
          <PaginationFooter
            hasMore={Boolean(nextCursor)}
            loading={loadingMore}
            onLoadMore={() => void loadMoreDrives()}
            label="Load More Drives"
          />
        }
        renderItem={({ item }) => {
          const initials = item.companyName.slice(0, 2).toUpperCase();
          return (
            <Pressable
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              onPress={() =>
                router.push({ pathname: '/drive/[driveId]', params: { driveId: item.driveId } })
              }
            >
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
                <View style={styles.titleCol}>
                  <Text style={styles.company} numberOfLines={1}>
                    {item.companyName}
                  </Text>
                  <Text style={styles.role} numberOfLines={1}>
                    {item.roleTitle}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    item.status === 'PUBLISHED' ? styles.statusOpen : styles.statusClosed
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      item.status === 'PUBLISHED' ? styles.statusTextOpen : styles.statusTextClosed
                    ]}
                  >
                    {item.status}
                  </Text>
                </View>
              </View>

              <View style={styles.metaGrid}>
                <View style={styles.metaItem}>
                  <Ionicons name="school-outline" size={14} color="#64748b" />
                  <Text style={styles.metaText}>CGPA {item.eligibility.minCgpa}+</Text>
                </View>
                <View style={styles.metaItem}>
                  <Ionicons name="location-outline" size={14} color="#64748b" />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {item.locations.join(', ')}
                  </Text>
                </View>
              </View>

              <View style={styles.cardFooter}>
                <View style={styles.metaItem}>
                  <Ionicons name="calendar-outline" size={14} color="#64748b" />
                  <Text style={styles.metaText}>
                    Closes {new Date(item.closeAt).toLocaleDateString()}
                  </Text>
                </View>
                <View style={styles.ctaRow}>
                  <Text style={styles.ctaText}>Details</Text>
                  <Ionicons name="chevron-forward" size={15} color="#4f46e5" />
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: '#0f172a' },
  chipsContainer: { height: 42, flexShrink: 0, justifyContent: 'center', marginBottom: 10 },
  chipsWrap: { alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  chip: {
    height: 34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  chipActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  chipTextActive: { color: '#ffffff' },
  card: {
    backgroundColor: '#ffffff',
    padding: 15,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 1
  },
  cardPressed: { backgroundColor: '#f8fafc' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: { fontSize: 13, fontWeight: '800', color: '#4338ca' },
  titleCol: { flex: 1 },
  company: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  role: { fontSize: 13, color: '#4338ca', fontWeight: '600', marginTop: 1 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  statusOpen: { backgroundColor: '#dcfce7' },
  statusClosed: { backgroundColor: '#e2e8f0' },
  statusText: { fontSize: 10, fontWeight: '800' },
  statusTextOpen: { color: '#15803d' },
  statusTextClosed: { color: '#475569' },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 12 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12, color: '#475569' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    marginTop: 12,
    paddingTop: 10
  },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  ctaText: { fontSize: 12, fontWeight: '700', color: '#4f46e5' },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 6 },
  errorText: { color: '#be123c', fontSize: 12, marginBottom: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center' }
});
