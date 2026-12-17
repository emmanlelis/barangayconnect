import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  RefreshControl,
  Alert,
  Platform,
  StatusBar,
  Linking,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { complaintAPI, resolveApiAssetUrl } from '../services/api';

const STATUS_FILTERS = ['All', 'Ongoing', 'Closed', 'Pangkat Tagapagkasundo'];
const ACTIVE_BLOTTER_STATUSES = new Set([
  'new',
  'ongoing',
  'ongoing-no-mediation',
  'ongoing-2nd',
  'ongoing-3rd',
]);
const CLOSED_BLOTTER_STATUSES = new Set(['resolved', 'no-show', 'certificate-action']);

const formatScheduleDate = (value) => {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
};

const normalizeStatusFilter = (filter) => {
  if (STATUS_FILTERS.includes(filter)) return filter;
  if (['Pending', 'In Progress', 'Under Review'].includes(filter)) return 'Ongoing';
  if (['Resolved', 'No Show', 'Closed'].includes(filter)) return 'Closed';
  if (['Lupon', 'Pangkat', 'Pangkat Tagapamayapa', 'Lupon ng Tagapamayapa'].includes(filter)) {
    return 'Pangkat Tagapagkasundo';
  }
  return 'All';
};

const getComplaintStatusGroup = (complaint) => {
  const blotterStatus = complaint.blotterUpdate?.blotterStatus?.toLowerCase();

  if (blotterStatus === 'lupon') return 'Pangkat Tagapagkasundo';
  if (
    CLOSED_BLOTTER_STATUSES.has(blotterStatus)
    || ['Resolved', 'No Show', 'Closed'].includes(complaint.status)
  ) {
    return 'Closed';
  }
  if (
    ACTIVE_BLOTTER_STATUSES.has(blotterStatus)
    || ['Pending', 'In Progress', 'Under Review'].includes(complaint.status)
  ) {
    return 'Ongoing';
  }
  return null;
};

const StatusScreen = ({ navigation, route }) => {
  const { user } = useAuth();
  const isVerified = user?.isVerified === true && user?.verificationStatus === 'verified';
  const [complaints, setComplaints] = useState([]);
  const [selectedFilter, setSelectedFilter] = useState(
    normalizeStatusFilter(route?.params?.initialFilter)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedComplaint, setSelectedComplaint] = useState(null);

  const loadComplaints = useCallback(async () => {
    setIsLoading(true);
    try {
      const complaintsById = new Map();
      const limit = 50;
      let page = 1;
      let hasNextPage = true;

      while (hasNextPage) {
        const response = await complaintAPI.getMyComplaints({ page, limit });

        if (!response.success) {
          Alert.alert('Error', response.message || 'Failed to load blotters');
          return;
        }

        const pageComplaints = response.data?.complaints;
        if (!Array.isArray(pageComplaints)) {
          throw new Error('The server returned an invalid blotter list');
        }

        pageComplaints.forEach((complaint) => {
          const caseNumber = complaint.blotterUpdate?.caseNumber?.trim().toLowerCase();
          const key = caseNumber ? `case:${caseNumber}` : `id:${complaint._id}`;
          if (!complaintsById.has(key)) {
            complaintsById.set(key, complaint);
          }
        });

        hasNextPage = response.data?.pagination?.hasNext === true;
        page += 1;
      }

      const nextComplaints = [...complaintsById.values()].sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
      );
      setComplaints(nextComplaints);
      setSelectedComplaint((currentComplaint) => {
        if (!currentComplaint) return currentComplaint;

        const caseNumber = currentComplaint.blotterUpdate?.caseNumber?.trim().toLowerCase();
        return nextComplaints.find((complaint) => complaint._id === currentComplaint._id)
          || (caseNumber
            ? nextComplaints.find(
              (complaint) => complaint.blotterUpdate?.caseNumber?.trim().toLowerCase() === caseNumber
            )
            : null)
          || currentComplaint;
      });
    } catch (error) {
      console.error('Load blotters error:', error);
      const detail = error?.error ? `\n${error.error}` : '';
      Alert.alert('Error', `${error?.message || 'Failed to load blotters'}${detail}`);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  useEffect(() => {
    if (route?.params?.initialFilter) {
      setSelectedFilter(normalizeStatusFilter(route.params.initialFilter));
    }
  }, [route?.params?.initialFilter]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadComplaints();
    setRefreshing(false);
  };

  const visibleComplaints = selectedFilter === 'All'
    ? complaints
    : complaints.filter((complaint) => getComplaintStatusGroup(complaint) === selectedFilter);

  const getStatusColor = (status) => {
    switch (status) {
      case 'Pending': return '#007AFF';
      case 'In Progress': return '#FF9500';
      case 'Resolved': return '#34C759';
      case 'No Show': return '#FF3B30';
      case 'Rejected': return '#FF3B30';
      default: return '#007AFF';
    }
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const openDocument = async (url) => {
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (canOpen) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Error', 'Cannot open this document');
      }
    } catch (error) {
      console.error('Error opening document:', error);
      Alert.alert('Error', 'Failed to open document');
    }
  };

  const handleComplaintPress = async (complaint) => {
    setSelectedComplaint(complaint);
    await loadComplaints();
  };

  const renderDetailView = () => {
    if (!selectedComplaint) return null;

      const documents = Array.isArray(selectedComplaint.blotterUpdate?.generatedDocuments)
      ? selectedComplaint.blotterUpdate.generatedDocuments
      : [];
    const attachments = Array.isArray(selectedComplaint.blotterUpdate?.attachments)
      ? selectedComplaint.blotterUpdate.attachments
      : [];
    const storedActivityHistory = Array.isArray(selectedComplaint.blotterUpdate?.activityHistory)
      ? selectedComplaint.blotterUpdate.activityHistory
      : [];
    const activityHistory = storedActivityHistory.length > 0
      ? [...storedActivityHistory].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      : selectedComplaint.createdAt
        ? [{ action: 'Blotter submitted', createdAt: selectedComplaint.createdAt }]
        : [];
    const latestRescheduleActivityIndex = activityHistory.findIndex((activity) =>
      /reschedul/i.test(activity.action || '')
    );
    const scheduledDate = formatScheduleDate(selectedComplaint.blotterUpdate?.mediationDate);
    const pangkatMemberEntries = [
      ['Pangkat Member 1', selectedComplaint.blotterUpdate?.pangkatMembers?.member1],
      ['Pangkat Member 2', selectedComplaint.blotterUpdate?.pangkatMembers?.member2],
      ['Pangkat Member 3', selectedComplaint.blotterUpdate?.pangkatMembers?.member3],
    ].filter(([, name]) => typeof name === 'string' && name.trim());

    return (
      <View style={styles.detailContainer}>
        <ScrollView
          style={styles.detailScroll}
          showsVerticalScrollIndicator={true}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <View style={styles.detailHeader}>
            <TouchableOpacity 
              style={styles.detailCloseButton}
              onPress={() => setSelectedComplaint(null)}
              activeOpacity={0.7}
            >
              <Text style={styles.detailCloseText}>← Back</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.detailContent}>
            <Text style={styles.detailTitle}>{selectedComplaint.title}</Text>

            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>Complaint Information</Text>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Status:</Text>
                <Text style={styles.detailValue}>{selectedComplaint.status}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Category:</Text>
                <Text style={styles.detailValue}>{selectedComplaint.category}</Text>
              </View>
            </View>

            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>Description</Text>
              <Text style={styles.detailDescription}>{selectedComplaint.description}</Text>
            </View>

            {selectedComplaint.blotterUpdate && (
              <>
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Blotter Case Information</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Case Number:</Text>
                    <Text style={styles.detailValue}>{selectedComplaint.blotterUpdate.caseNumber || 'N/A'}</Text>
                  </View>
                  {selectedComplaint.blotterUpdate.mediationDate && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Mediation Date:</Text>
                      <Text style={styles.detailValue}>
                        {formatDate(selectedComplaint.blotterUpdate.mediationDate)}
                        {selectedComplaint.blotterUpdate.mediationTime ? ` ${selectedComplaint.blotterUpdate.mediationTime}` : ''}
                      </Text>
                    </View>
                  )}
                </View>

                {pangkatMemberEntries.length > 0 && (
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>Pangkat Tagapagkasundo Members</Text>
                    {pangkatMemberEntries.map(([label, name]) => (
                      <View key={label} style={styles.detailRow}>
                        <Text style={styles.detailLabel}>{label}:</Text>
                        <Text style={styles.detailValue}>{name}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {attachments.length > 0 && (
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>Attached Photos / Videos ({attachments.length})</Text>
                    <View style={styles.attachmentsGrid}>
                      {attachments.map((attachment, index) => {
                        const attachmentUrl = resolveApiAssetUrl(attachment.url || attachment.secure_url || attachment.path);
                        const isVideo = attachment.resourceType === 'video' || /\.(mp4|mov|webm|m4v)$/i.test(attachmentUrl);

                        return (
                          <TouchableOpacity
                            key={attachment._id || attachmentUrl || `attachment-${index}`}
                            style={styles.attachmentCard}
                            onPress={() => attachmentUrl && openDocument(attachmentUrl)}
                            activeOpacity={0.8}
                          >
                            {attachmentUrl && !isVideo ? (
                              <Image
                                source={{ uri: attachmentUrl }}
                                style={styles.attachmentImage}
                                resizeMode="cover"
                              />
                            ) : (
                              <View style={styles.attachmentPlaceholder}>
                                <Text style={styles.attachmentTypeText}>{isVideo ? 'Video' : 'Attachment'}</Text>
                              </View>
                            )}
                            <Text style={styles.attachmentName} numberOfLines={2}>
                              {attachment.filename || `Attachment ${index + 1}`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}

                {documents.length > 0 && (
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>📎 Attached Documents ({documents.length})</Text>
                    <Text style={styles.documentHint}>Tap any document to view it</Text>
                    {documents.map((doc, index) => (
                      <TouchableOpacity
                        key={doc._id || `doc-${index}`}
                        style={styles.documentCard}
                        onPress={() => openDocument(doc.url)}
                        activeOpacity={0.7}
                      >
                        <View style={styles.documentCardContent}>
                          <View style={styles.documentIcon}>
                            <Text style={styles.documentIconText}>📄</Text>
                          </View>
                          <View style={styles.documentInfo}>
                            <Text style={styles.documentName} numberOfLines={2}>
                              {doc.filename || doc.subject || `Document ${index + 1}`}
                            </Text>
                            <Text style={styles.documentType}>
                              {doc.documentType ? doc.documentType.charAt(0).toUpperCase() + doc.documentType.slice(1) : 'Document'}
                            </Text>
                            {doc.uploadedAt && (
                              <Text style={styles.documentDate}>{formatDate(doc.uploadedAt)}</Text>
                            )}
                          </View>
                          <View style={styles.documentArrow}>
                            <Text style={styles.documentArrowText}>→</Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {activityHistory.length > 0 && (
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>Blotter Activity</Text>
                    <ScrollView
                      style={styles.activityHistoryScroll}
                      contentContainerStyle={styles.activityHistoryContent}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                    >
                      {activityHistory.map((activity, index) => {
                        const details = activity.details || '';
                        const needsScheduleDate = index === latestRescheduleActivityIndex
                          && scheduledDate
                          && !/\d{4}-\d{2}-\d{2}/.test(details);
                        const activityDetails = needsScheduleDate
                          ? [
                            details,
                            `Rescheduled to: ${scheduledDate}${selectedComplaint.blotterUpdate?.mediationTime
                              ? ` · Time: ${selectedComplaint.blotterUpdate.mediationTime}`
                              : ''}`
                          ].filter(Boolean).join(' · ')
                          : details;

                        return (
                          <View key={activity._id || `${activity.action}-${activity.createdAt}-${index}`} style={styles.activityItem}>
                            <View style={styles.activityDot} />
                            <View style={styles.activityContent}>
                              <Text style={styles.activityAction}>{activity.action}</Text>
                              {activityDetails ? (
                                <Text style={styles.activityDetails}>{activityDetails}</Text>
                              ) : null}
                              {activity.createdAt && (
                                <Text style={styles.activityDate}>{formatDate(activity.createdAt)}</Text>
                              )}
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}
              </>
            )}

            <View style={styles.spacer} />
          </View>
        </ScrollView>
      </View>
    );
  };

  const renderComplaintCard = (complaint) => (
    <TouchableOpacity
      key={complaint._id}
      style={styles.complaintCard}
      onPress={() => handleComplaintPress(complaint)}
    >
      <View style={styles.complaintHeader}>
        <Text style={styles.complaintTitle} numberOfLines={2}>
          {complaint.title}
        </Text>
        <Text style={[styles.statusBadge, { backgroundColor: getStatusColor(complaint.status) }]}>
          {complaint.status}
        </Text>
      </View>
      <View style={styles.complaintFooter}>
        <View style={styles.footerLeft}>
          <Text style={styles.categoryText}>{complaint.category}</Text>
        </View>
        <Text style={styles.dateText}>{formatDate(complaint.createdAt)}</Text>
      </View>

      {complaint.blotterUpdate && (
        <View style={styles.blotterUpdateContainer}>
          <Text style={styles.blotterCaseText}>Case: {complaint.blotterUpdate.caseNumber || 'N/A'}</Text>

          {complaint.blotterUpdate.mediationDate && (
            <Text style={styles.blotterMetaText}>
              Mediation Schedule: {formatDate(complaint.blotterUpdate.mediationDate)}
              {complaint.blotterUpdate.mediationTime ? ` ${complaint.blotterUpdate.mediationTime}` : ''}
            </Text>
          )}

        </View>
      )}
    </TouchableOpacity>
  );

  if (selectedComplaint) {
    return renderDetailView();
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.header}>
        <Text style={styles.title}>Blotter Status</Text>
        <Text style={styles.subtitle}>Track your submitted blotters</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} activeOpacity={0.8}>
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.homeButton} activeOpacity={0.8}>
            <Text style={styles.homeText}>Home</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.filterContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterButtons}
        >
          {STATUS_FILTERS.map(filter => (
            <TouchableOpacity
              key={filter}
              style={[
                styles.filterButton,
                selectedFilter === filter && styles.filterButtonSelected
              ]}
              onPress={() => setSelectedFilter(filter)}
            >
              <Text style={[
                styles.filterText,
                selectedFilter === filter && styles.filterTextSelected
              ]}>
                {filter}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.complaintsContainer}>
        {isLoading ? (
          <View style={styles.loadingContainer}>
            <Text style={styles.loadingText}>Loading blotters...</Text>
          </View>
        ) : visibleComplaints.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No blotters found</Text>
            <Text style={styles.emptySubtext}>
              {selectedFilter === 'All' 
                ? 'You haven\'t submitted any blotters yet'
                : `No ${selectedFilter.toLowerCase()} blotters found`
              }
            </Text>
            {selectedFilter === 'All' && (
              <TouchableOpacity
                style={[styles.submitButton, !isVerified && styles.submitButtonDisabled]}
                onPress={() => navigation.navigate('Blotter')}
                disabled={!isVerified}
                accessibilityState={{ disabled: !isVerified }}
              >
                <Text style={styles.submitButtonText}>
                  {isVerified ? 'Submit Your First Blotter' : 'Available after account verification'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          visibleComplaints.map(renderComplaintCard)
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    padding: 20,
    paddingBottom: 10,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 14 : 20,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    marginTop: 14,
    zIndex: 20,
    elevation: 20,
  },
  backButton: {
    flex: 1,
    backgroundColor: '#007AFF',
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '600',
  },
  homeButton: {
    flex: 1,
    backgroundColor: '#34C759',
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  homeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#1a1a1a',
  },
  subtitle: {
    fontSize: 16,
    opacity: 0.7,
    color: '#666',
  },
  filterContainer: {
    marginBottom: 16,
  },
  filterButtons: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 8,
  },
  filterButton: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#f8f9fa',
  },
  filterButtonSelected: {
    backgroundColor: '#007AFF',
    borderColor: '#007AFF',
  },
  filterText: {
    fontSize: 14,
    color: '#1a1a1a',
  },
  filterTextSelected: {
    color: '#fff',
  },
  complaintsContainer: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  loadingText: {
    fontSize: 16,
    color: '#666',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1a1a1a',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 20,
  },
  submitButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    padding: 16,
    paddingHorizontal: 24,
  },
  submitButtonDisabled: {
    backgroundColor: '#9ca3af',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  complaintCard: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    backgroundColor: '#fff',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  complaintHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  complaintTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1a1a1a',
    flex: 1,
    marginRight: 12,
  },
  statusBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  complaintFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  footerLeft: {
    flex: 1,
    minWidth: 0,
  },
  categoryText: {
    fontSize: 12,
    opacity: 0.7,
    color: '#666',
    flexShrink: 1,
  },
  dateText: {
    fontSize: 12,
    opacity: 0.7,
    color: '#666',
    flexShrink: 0,
  },
  blotterUpdateContainer: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
    paddingTop: 10,
  },
  blotterCaseText: {
    fontSize: 12,
    color: '#333',
    fontWeight: '600',
    marginBottom: 4,
  },
  blotterMetaText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 2,
  },

  // Detail View Styles
  detailContainer: {
    flex: 1,
    backgroundColor: '#f4f7fb',
  },
  detailScroll: {
    flex: 1,
  },
  detailHeader: {
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 14 : 14,
    paddingHorizontal: 20,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e6eaf2',
  },
  detailCloseButton: {
    paddingVertical: 8,
  },
  detailCloseText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#007AFF',
  },
  detailContent: {
    padding: 20,
  },
  detailTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 20,
  },
  detailSection: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e6eaf2',
  },
  detailSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#667085',
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '500',
    color: '#111827',
    flex: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  detailDescription: {
    fontSize: 14,
    lineHeight: 21,
    color: '#374151',
  },
  documentHint: {
    fontSize: 12,
    color: '#9ca3af',
    marginBottom: 12,
    fontStyle: 'italic',
  },
  documentCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  documentCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  documentIcon: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#dbeafe',
    justifyContent: 'center',
    alignItems: 'center',
  },
  documentIconText: {
    fontSize: 24,
  },
  documentInfo: {
    flex: 1,
  },
  documentName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  documentType: {
    fontSize: 12,
    color: '#667085',
    marginTop: 2,
  },
  documentDate: {
    fontSize: 11,
    color: '#9ca3af',
    marginTop: 2,
  },
  documentArrow: {
    width: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  documentArrowText: {
    fontSize: 18,
    color: '#007AFF',
  },
  attachmentsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  attachmentCard: {
    width: '48%',
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  attachmentImage: {
    width: '100%',
    height: 120,
  },
  attachmentPlaceholder: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f3f4f6',
  },
  attachmentTypeText: {
    color: '#4b5563',
    fontSize: 14,
    fontWeight: '600',
  },
  attachmentName: {
    padding: 8,
    fontSize: 12,
    color: '#4b5563',
  },
  activityHistoryScroll: {
    maxHeight: 360,
    borderWidth: 1,
    borderColor: '#e6eaf2',
    borderRadius: 8,
    backgroundColor: '#f8fafc',
  },
  activityHistoryContent: {
    padding: 10,
  },
  activityItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  activityDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#007AFF',
    marginTop: 5,
    marginRight: 12,
  },
  activityContent: {
    flex: 1,
  },
  activityAction: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  activityDetails: {
    fontSize: 13,
    color: '#4b5563',
    marginTop: 4,
  },
  activityDate: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  spacer: {
    height: 40,
  },
});

export default StatusScreen;
