import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { PaginationFooter } from '../../src/components/PaginationFooter';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type {
  AuditEvent,
  DashboardSummary,
  DriveStatus,
  PlacementDrive,
  UserProfile
} from '../../src/types/domain';

type AdminTab = 'DRIVES' | 'STUDENTS' | 'AUDIT';

export default function MobileAdminScreen() {
  const { idToken } = useMobileAuth();
  const [tab, setTab] = useState<AdminTab>('DRIVES');

  // Drives management state
  const [driveStatus, setDriveStatus] = useState<DriveStatus>('PUBLISHED');
  const [drives, setDrives] = useState<PlacementDrive[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(false);
  const [loadingMoreDrives, setLoadingMoreDrives] = useState(false);
  const [drivesNextCursor, setDrivesNextCursor] = useState<string | undefined>();
  const [showAddDrive, setShowAddDrive] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [description, setDescription] = useState('');
  const [minCgpa, setMinCgpa] = useState('7.0');
  const [deptsCsv, setDeptsCsv] = useState('CSE,ECE,IT');
  const [locsCsv, setLocsCsv] = useState('Bengaluru');
  const [savingDrive, setSavingDrive] = useState(false);

  // Student monitoring state
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadingMoreStudents, setLoadingMoreStudents] = useState(false);
  const [studentsNextCursor, setStudentsNextCursor] = useState<string | undefined>();
  const [studentSearch, setStudentSearch] = useState('');

  // Staff provisioning, audit & summary state
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [loadingMoreAudit, setLoadingMoreAudit] = useState(false);
  const [auditNextCursor, setAuditNextCursor] = useState<string | undefined>();
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<'RECRUITER' | 'TPO'>('RECRUITER');
  const [staffCompany, setStaffCompany] = useState('');
  const [provisioning, setProvisioning] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDrives = useCallback(async () => {
    if (!idToken) return;
    setLoadingDrives(true);
    setDrivesNextCursor(undefined);
    setError(null);
    try {
      const res = await mobileApiRequest<PlacementDrive[]>(`/drives?status=${driveStatus}&limit=40`, {
        token: idToken
      });
      setDrives(res.data);
      setDrivesNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to fetch drives.');
    } finally {
      setLoadingDrives(false);
    }
  }, [idToken, driveStatus]);

  const loadMoreDrives = useCallback(async () => {
    if (!idToken || !drivesNextCursor || loadingMoreDrives) return;
    setLoadingMoreDrives(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status: driveStatus,
        limit: '40',
        cursor: drivesNextCursor
      });
      const res = await mobileApiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, {
        token: idToken
      });
      setDrives((current) => {
        const existing = new Set(current.map((drive) => drive.driveId));
        return [...current, ...res.data.filter((drive) => !existing.has(drive.driveId))];
      });
      setDrivesNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more drives.');
    } finally {
      setLoadingMoreDrives(false);
    }
  }, [idToken, driveStatus, drivesNextCursor, loadingMoreDrives]);

  const loadStudents = useCallback(async () => {
    if (!idToken) return;
    setLoadingStudents(true);
    setStudentsNextCursor(undefined);
    setError(null);
    try {
      const params = new URLSearchParams({ role: 'STUDENT', limit: '100' });
      if (studentSearch.trim()) params.set('search', studentSearch.trim());
      const res = await mobileApiRequest<UserProfile[]>(`/users?${params.toString()}`, {
        token: idToken
      });
      setStudents(res.data);
      setStudentsNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to fetch students.');
    } finally {
      setLoadingStudents(false);
    }
  }, [idToken, studentSearch]);

  const loadMoreStudents = useCallback(async () => {
    if (!idToken || !studentsNextCursor || loadingMoreStudents) return;
    setLoadingMoreStudents(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        role: 'STUDENT',
        limit: '100',
        cursor: studentsNextCursor
      });
      if (studentSearch.trim()) params.set('search', studentSearch.trim());
      const res = await mobileApiRequest<UserProfile[]>(`/users?${params.toString()}`, {
        token: idToken
      });
      setStudents((current) => {
        const existing = new Set(current.map((student) => student.userId));
        return [...current, ...res.data.filter((student) => !existing.has(student.userId))];
      });
      setStudentsNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more students.');
    } finally {
      setLoadingMoreStudents(false);
    }
  }, [idToken, studentsNextCursor, loadingMoreStudents, studentSearch]);

  const loadAuditAndSummary = useCallback(async () => {
    if (!idToken) return;
    setLoadingAudit(true);
    setAuditNextCursor(undefined);
    setError(null);
    try {
      const [sumRes, auditRes] = await Promise.all([
        mobileApiRequest<DashboardSummary>('/dashboard/summary', { token: idToken }),
        mobileApiRequest<AuditEvent[]>('/audit?limit=30', { token: idToken })
      ]);
      setSummary(sumRes.data);
      setAuditEvents(auditRes.data);
      setAuditNextCursor(auditRes.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to fetch audit log.');
    } finally {
      setLoadingAudit(false);
    }
  }, [idToken]);

  const loadMoreAudit = useCallback(async () => {
    if (!idToken || !auditNextCursor || loadingMoreAudit) return;
    setLoadingMoreAudit(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '30', cursor: auditNextCursor });
      const res = await mobileApiRequest<AuditEvent[]>(`/audit?${params.toString()}`, {
        token: idToken
      });
      setAuditEvents((current) => {
        const existing = new Set(current.map((event) => event.eventId));
        return [...current, ...res.data.filter((event) => !existing.has(event.eventId))];
      });
      setAuditNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more audit events.');
    } finally {
      setLoadingMoreAudit(false);
    }
  }, [idToken, auditNextCursor, loadingMoreAudit]);

  useEffect(() => {
    if (tab === 'DRIVES') void loadDrives();
    else if (tab === 'STUDENTS') void loadStudents();
    else void loadAuditAndSummary();
  }, [tab, loadDrives, loadStudents, loadAuditAndSummary]);

  const handleProvisionStaff = async () => {
    if (!idToken || !staffEmail.trim() || !staffName.trim()) {
      setError('Staff email and full name are required.');
      return;
    }
    setProvisioning(true);
    setError(null);
    setNotice(null);
    try {
      await mobileApiRequest('/users/provision', {
        method: 'POST',
        token: idToken,
        body: {
          email: staffEmail.trim().toLowerCase(),
          fullName: staffName.trim(),
          role: staffRole,
          ...(staffCompany.trim() ? { companyName: staffCompany.trim() } : {})
        }
      });
      setStaffEmail('');
      setStaffName('');
      setStaffCompany('');
      setNotice(`Provisioned ${staffRole} account.`);
      await loadAuditAndSummary();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Provisioning failed.');
    } finally {
      setProvisioning(false);
    }
  };

  const handleCreateAndPublish = async (publishNow: boolean) => {
    if (!idToken || !companyName.trim() || !roleTitle.trim() || !description.trim()) {
      setError('Company name, role title, and description are required.');
      return;
    }
    setSavingDrive(true);
    setError(null);
    try {
      const now = Date.now();
      const res = await mobileApiRequest<PlacementDrive>('/drives', {
        method: 'POST',
        token: idToken,
        body: {
          companyName: companyName.trim(),
          roleTitle: roleTitle.trim(),
          description: description.trim(),
          eligibility: {
            minCgpa: Number(minCgpa) || 0,
            allowedDepartments: deptsCsv
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          },
          locations: locsCsv
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          assignedRecruiterIds: [],
          openAt: new Date(now).toISOString(),
          closeAt: new Date(now + 14 * 86400_000).toISOString()
        }
      });
      if (publishNow) {
        await mobileApiRequest(`/drives/${res.data.driveId}/publish`, {
          method: 'POST',
          token: idToken
        });
        setDriveStatus('PUBLISHED');
      } else {
        setDriveStatus('DRAFT');
      }
      setCompanyName('');
      setRoleTitle('');
      setDescription('');
      setShowAddDrive(false);
      await loadDrives();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to create drive.');
    } finally {
      setSavingDrive(false);
    }
  };

  const handleDriveAction = async (driveId: string, action: 'publish' | 'close' | 'delete') => {
    if (!idToken) return;
    try {
      if (action === 'delete') {
        await mobileApiRequest(`/drives/${driveId}`, { method: 'DELETE', token: idToken });
      } else {
        await mobileApiRequest(`/drives/${driveId}/${action}`, { method: 'POST', token: idToken });
      }
      await loadDrives();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Drive action failed.');
    }
  };

  const handleToggleStudentStatus = (student: UserProfile) => {
    if (!idToken) return;
    const nextStatus = student.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    Alert.alert(
      nextStatus === 'DISABLED' ? 'Block Student?' : 'Unblock Student?',
      nextStatus === 'DISABLED'
        ? `Block ${student.fullName} (${student.email}) from signing in or applying?`
        : `Restore active access for ${student.fullName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextStatus === 'DISABLED' ? 'Block' : 'Unblock',
          style: nextStatus === 'DISABLED' ? 'destructive' : 'default',
          onPress: async () => {
            try {
              await mobileApiRequest(`/users/${student.userId}/status`, {
                method: 'PATCH',
                token: idToken,
                body: { status: nextStatus }
              });
              await loadStudents();
            } catch (err) {
              setError(err instanceof MobileApiError ? err.message : 'Unable to update status.');
            }
          }
        }
      ]
    );
  };

  return (
    <View style={styles.container}>
      <OfflineBanner />

      <View style={styles.segmentWrap}>
        <Pressable
          style={[styles.segmentBtn, tab === 'DRIVES' && styles.segmentActive]}
          onPress={() => setTab('DRIVES')}
        >
          <Ionicons
            name="briefcase-outline"
            size={16}
            color={tab === 'DRIVES' ? '#ffffff' : '#475569'}
          />
          <Text style={[styles.segmentText, tab === 'DRIVES' && styles.segmentTextActive]}>
            Manage Drives
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, tab === 'STUDENTS' && styles.segmentActive]}
          onPress={() => setTab('STUDENTS')}
        >
          <Ionicons
            name="people-outline"
            size={15}
            color={tab === 'STUDENTS' ? '#ffffff' : '#475569'}
          />
          <Text style={[styles.segmentText, tab === 'STUDENTS' && styles.segmentTextActive]}>
            Students
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, tab === 'AUDIT' && styles.segmentActive]}
          onPress={() => setTab('AUDIT')}
        >
          <Ionicons
            name="analytics-outline"
            size={15}
            color={tab === 'AUDIT' ? '#ffffff' : '#475569'}
          />
          <Text style={[styles.segmentText, tab === 'AUDIT' && styles.segmentTextActive]}>
            Staff & Audit
          </Text>
        </Pressable>
      </View>

      {notice && <Text style={styles.noticeText}>{notice}</Text>}

      {error && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={16} color="#be123c" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {tab === 'DRIVES' ? (
        <>
          <View style={styles.driveToolbar}>
            <View style={styles.statusRow}>
              {(['PUBLISHED', 'DRAFT', 'CLOSED'] as DriveStatus[]).map((s) => (
                <Pressable
                  key={s}
                  style={[styles.filterPill, driveStatus === s && styles.filterPillActive]}
                  onPress={() => setDriveStatus(s)}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      driveStatus === s && styles.filterPillTextActive
                    ]}
                  >
                    {s}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={styles.addBtn} onPress={() => setShowAddDrive((v) => !v)}>
              <Ionicons name={showAddDrive ? 'close' : 'add'} size={16} color="#ffffff" />
              <Text style={styles.addBtnText}>{showAddDrive ? 'Close' : 'Add Drive'}</Text>
            </Pressable>
          </View>

          {showAddDrive && (
            <View style={styles.formCard}>
              <Text style={styles.formTitle}>New Placement Drive</Text>
              <TextInput
                style={styles.input}
                placeholder="Company Name (e.g. Vertex Cloud)"
                placeholderTextColor="#94a3b8"
                value={companyName}
                onChangeText={setCompanyName}
              />
              <TextInput
                style={styles.input}
                placeholder="Role Title (e.g. Software Engineer)"
                placeholderTextColor="#94a3b8"
                value={roleTitle}
                onChangeText={setRoleTitle}
              />
              <TextInput
                style={styles.input}
                placeholder="Role Description"
                placeholderTextColor="#94a3b8"
                value={description}
                onChangeText={setDescription}
              />
              <View style={styles.rowGap}>
                <TextInput
                  style={[styles.input, styles.flex]}
                  placeholder="Min CGPA"
                  keyboardType="decimal-pad"
                  value={minCgpa}
                  onChangeText={setMinCgpa}
                />
                <TextInput
                  style={[styles.input, styles.flex]}
                  placeholder="Locations"
                  value={locsCsv}
                  onChangeText={setLocsCsv}
                />
              </View>
              <TextInput
                style={styles.input}
                placeholder="Departments (CSE,ECE,IT)"
                value={deptsCsv}
                onChangeText={setDeptsCsv}
              />
              <View style={styles.rowGap}>
                <Pressable
                  style={[styles.actionBtn, styles.draftBtn]}
                  onPress={() => void handleCreateAndPublish(false)}
                  disabled={savingDrive}
                >
                  <Text style={styles.draftBtnText}>Save Draft</Text>
                </Pressable>
                <Pressable
                  style={[styles.actionBtn, styles.pubBtn]}
                  onPress={() => void handleCreateAndPublish(true)}
                  disabled={savingDrive}
                >
                  {savingDrive ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.pubBtnText}>Publish Now</Text>
                  )}
                </Pressable>
              </View>
            </View>
          )}

          <FlatList
            data={drives}
            keyExtractor={(item) => item.driveId}
            refreshControl={
              <RefreshControl refreshing={loadingDrives} onRefresh={loadDrives} tintColor="#4f46e5" />
            }
            ListEmptyComponent={
              <Text style={styles.empty}>No {driveStatus.toLowerCase()} drives found.</Text>
            }
            ListFooterComponent={
              <PaginationFooter
                hasMore={Boolean(drivesNextCursor)}
                loading={loadingMoreDrives}
                onLoadMore={() => void loadMoreDrives()}
                label="Load More Drives"
              />
            }
            renderItem={({ item }) => (
              <View style={styles.card}>
                <View style={styles.cardRow}>
                  <View style={styles.flex}>
                    <Text style={styles.cardTitle}>{item.companyName}</Text>
                    <Text style={styles.cardSub}>{item.roleTitle}</Text>
                  </View>
                  <Text style={styles.badge}>{item.status}</Text>
                </View>
                <Text style={styles.meta}>
                  CGPA {item.eligibility.minCgpa}+ • {item.locations.join(', ')}
                </Text>
                <View style={styles.cardActions}>
                  {item.status === 'DRAFT' && (
                    <Pressable
                      style={styles.smPrimary}
                      onPress={() => void handleDriveAction(item.driveId, 'publish')}
                    >
                      <Ionicons name="rocket-outline" size={14} color="#ffffff" />
                      <Text style={styles.smPrimaryText}>Publish</Text>
                    </Pressable>
                  )}
                  {item.status === 'PUBLISHED' && (
                    <Pressable
                      style={styles.smSecondary}
                      onPress={() => void handleDriveAction(item.driveId, 'close')}
                    >
                      <Ionicons name="lock-closed-outline" size={14} color="#334155" />
                      <Text style={styles.smSecondaryText}>Close</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={styles.smDanger}
                    onPress={() =>
                      Alert.alert('Remove Drive?', `Remove ${item.companyName}?`, [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Remove',
                          style: 'destructive',
                          onPress: () => void handleDriveAction(item.driveId, 'delete')
                        }
                      ])
                    }
                  >
                    <Ionicons name="trash-outline" size={14} color="#be123c" />
                    <Text style={styles.smDangerText}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            )}
          />
        </>
      ) : tab === 'STUDENTS' ? (
        <>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={18} color="#64748b" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search student name, email, dept..."
              placeholderTextColor="#94a3b8"
              value={studentSearch}
              onChangeText={setStudentSearch}
            />
          </View>
          <FlatList
            data={students}
            keyExtractor={(item) => item.userId}
            refreshControl={
              <RefreshControl
                refreshing={loadingStudents}
                onRefresh={loadStudents}
                tintColor="#4f46e5"
              />
            }
            ListEmptyComponent={<Text style={styles.empty}>No students found.</Text>}
            ListFooterComponent={
              <PaginationFooter
                hasMore={Boolean(studentsNextCursor)}
                loading={loadingMoreStudents}
                onLoadMore={() => void loadMoreStudents()}
                label="Load More Students"
              />
            }
            renderItem={({ item }) => {
              const isBlocked = item.status === 'DISABLED';
              return (
                <View style={styles.card}>
                  <View style={styles.cardRow}>
                    <View style={styles.flex}>
                      <Text style={styles.cardTitle}>{item.fullName}</Text>
                      <Text style={styles.meta}>{item.email}</Text>
                    </View>
                    <View style={[styles.statusBadge, isBlocked ? styles.blockedBg : styles.activeBg]}>
                      <Text style={[styles.statusTxt, isBlocked ? styles.blockedTxt : styles.activeTxt]}>
                        {isBlocked ? 'BLOCKED' : 'ACTIVE'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.cardActions}>
                    <Text style={[styles.meta, styles.flex]}>
                      {item.department ?? '—'} • CGPA {item.cgpa ?? '—'}
                    </Text>
                    <Pressable
                      style={isBlocked ? styles.smPrimary : styles.smDanger}
                      onPress={() => handleToggleStudentStatus(item)}
                    >
                      <Ionicons
                        name={isBlocked ? 'checkmark-circle-outline' : 'ban-outline'}
                        size={14}
                        color={isBlocked ? '#ffffff' : '#be123c'}
                      />
                      <Text style={isBlocked ? styles.smPrimaryText : styles.smDangerText}>
                        {isBlocked ? 'Unblock' : 'Block'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            }}
          />
        </>
      ) : (
        <FlatList
          data={auditEvents}
          keyExtractor={(item) => item.eventId}
          refreshControl={
            <RefreshControl
              refreshing={loadingAudit}
              onRefresh={loadAuditAndSummary}
              tintColor="#4f46e5"
            />
          }
          ListHeaderComponent={
            <>
              {summary && (
                <View style={styles.statsGrid}>
                  <View style={styles.statTile}>
                    <Text style={styles.statVal}>{summary.totalDrives}</Text>
                    <Text style={styles.statLbl}>Drives</Text>
                  </View>
                  <View style={styles.statTile}>
                    <Text style={styles.statVal}>{summary.publishedDrives}</Text>
                    <Text style={styles.statLbl}>Published</Text>
                  </View>
                  <View style={styles.statTile}>
                    <Text style={styles.statVal}>{summary.statusCounts.APPLIED ?? 0}</Text>
                    <Text style={styles.statLbl}>Applied</Text>
                  </View>
                  <View style={styles.statTile}>
                    <Text style={styles.statVal}>{summary.statusCounts.OFFERED ?? 0}</Text>
                    <Text style={styles.statLbl}>Offered</Text>
                  </View>
                </View>
              )}

              <View style={styles.formCard}>
                <Text style={styles.formTitle}>Provision Recruiter / TPO</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Staff Email"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={staffEmail}
                  onChangeText={setStaffEmail}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Full Name"
                  value={staffName}
                  onChangeText={setStaffName}
                />
                <View style={styles.rowGap}>
                  {(['RECRUITER', 'TPO'] as const).map((r) => (
                    <Pressable
                      key={r}
                      style={[
                        styles.actionBtn,
                        staffRole === r ? styles.pubBtn : styles.draftBtn
                      ]}
                      onPress={() => setStaffRole(r)}
                    >
                      <Text style={staffRole === r ? styles.pubBtnText : styles.draftBtnText}>
                        {r}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {staffRole === 'RECRUITER' && (
                  <TextInput
                    style={[styles.input, { marginTop: 8 }]}
                    placeholder="Company Name"
                    value={staffCompany}
                    onChangeText={setStaffCompany}
                  />
                )}
                <Pressable
                  style={[styles.actionBtn, styles.pubBtn, { marginTop: 8 }]}
                  onPress={() => void handleProvisionStaff()}
                  disabled={provisioning}
                >
                  <Text style={styles.pubBtnText}>
                    {provisioning ? 'Provisioning...' : 'Provision Account'}
                  </Text>
                </Pressable>
              </View>

              <Text style={styles.auditHeading}>Audit Trail ({auditEvents.length})</Text>
            </>
          }
          ListEmptyComponent={<Text style={styles.empty}>No audit events recorded.</Text>}
          ListFooterComponent={
            <PaginationFooter
              hasMore={Boolean(auditNextCursor)}
              loading={loadingMoreAudit}
              onLoadMore={() => void loadMoreAudit()}
              label="Load More Audit Events"
            />
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardRow}>
                <Text style={[styles.cardTitle, styles.flex]}>{item.action}</Text>
                <Text style={styles.badge}>{item.outcome}</Text>
              </View>
              <Text style={styles.meta}>
                {item.actorRole} • {item.entityType} • {new Date(item.timestamp).toLocaleString()}
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  flex: { flex: 1 },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#e2e8f0',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9
  },
  segmentActive: { backgroundColor: '#4f46e5' },
  segmentText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  segmentTextActive: { color: '#ffffff' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff1f2',
    padding: 10,
    borderRadius: 10,
    marginBottom: 10
  },
  errorText: { flex: 1, color: '#be123c', fontSize: 12 },
  driveToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  statusRow: { flexDirection: 'row', gap: 6 },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  filterPillActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  filterPillText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  filterPillTextActive: { color: '#ffffff' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10
  },
  addBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  formCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  formTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginBottom: 8 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    marginBottom: 8,
    color: '#0f172a'
  },
  rowGap: { flexDirection: 'row', gap: 8 },
  actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  draftBtn: { backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' },
  draftBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  pubBtn: { backgroundColor: '#4f46e5' },
  pubBtnText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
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
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13, color: '#0f172a' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  cardSub: { fontSize: 13, fontWeight: '600', color: '#4338ca' },
  badge: {
    fontSize: 10,
    fontWeight: '800',
    backgroundColor: '#eef2ff',
    color: '#3730a3',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99
  },
  meta: { fontSize: 12, color: '#64748b', marginTop: 4 },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  smPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4f46e5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  smPrimaryText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  smSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  smSecondaryText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  smDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  smDangerText: { fontSize: 12, fontWeight: '700', color: '#be123c' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  activeBg: { backgroundColor: '#dcfce7' },
  blockedBg: { backgroundColor: '#ffe4e6' },
  statusTxt: { fontSize: 10, fontWeight: '800' },
  activeTxt: { color: '#15803d' },
  blockedTxt: { color: '#be123c' },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 32, fontSize: 13 },
  noticeText: { fontSize: 12, fontWeight: '700', color: '#047857', marginBottom: 8 },
  statsGrid: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  statTile: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  statVal: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  statLbl: { fontSize: 10, fontWeight: '600', color: '#64748b', marginTop: 2 },
  auditHeading: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 8 }
});
