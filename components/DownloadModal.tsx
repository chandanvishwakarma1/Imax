import { EpisodeInfo, SeasonInfo, TVSeriesDetails } from '@/api/getProviders';
import { useSeasonEpisodes } from '@/hooks/useProviders';
import { ChevronDown, ChevronUp, Download, HardDrive, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    FlatList,
    Image,
    Modal,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

interface DownloadModalProps {
    visible: boolean;
    onClose: () => void;
    contentId: number;
    title: string;
    posterPath?: string;
    isSeries: boolean;
    seriesDetails?: TVSeriesDetails | null;
}

type QualityOption = '480p' | '720p' | '1080p';

const QUALITY_OPTIONS: { label: QualityOption; size: string }[] = [
    { label: '480p', size: '~400 MB' },
    { label: '720p', size: '~800 MB' },
    { label: '1080p', size: '~1.5 GB' },
];

export default function DownloadModal({
    visible,
    onClose,
    contentId,
    title,
    posterPath,
    isSeries,
    seriesDetails,
}: DownloadModalProps) {
    const [selectedQuality, setSelectedQuality] = useState<QualityOption>('720p');
    const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});

    const toggleSeason = useCallback((seasonNumber: number) => {
        setExpandedSeasons(prev => ({
            ...prev,
            [seasonNumber]: !prev[seasonNumber],
        }));
    }, []);

    const handleDownloadMovie = () => {
        // TODO: implement actual download logic
        console.log(`Downloading movie ${contentId} at ${selectedQuality}`);
        onClose();
    };

    const handleDownloadEpisode = (seasonNum: number, episodeNum: number, episodeName: string) => {
        // TODO: implement actual download logic
        console.log(`Downloading S${seasonNum}E${episodeNum} - ${episodeName} at ${selectedQuality}`);
    };

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="fullScreen">
            <SafeAreaView style={styles.container}>
                {/* Header */}
                <View style={styles.header}>
                    <View style={styles.headerLeft}>
                        <HardDrive size={22} color="#e50914" />
                        <Text style={styles.headerTitle}>Download</Text>
                    </View>
                    <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                        <X size={24} color="#ffffff" />
                    </TouchableOpacity>
                </View>

                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                    {/* Content Info */}
                    <View style={styles.contentHeader}>
                        {posterPath && (
                            <Image
                                source={{ uri: `https://image.tmdb.org/t/p/w200${posterPath}` }}
                                style={styles.poster}
                                resizeMode="cover"
                            />
                        )}
                        <View style={styles.contentInfo}>
                            <Text style={styles.title} numberOfLines={2}>{title}</Text>
                            <Text style={styles.typeText}>{isSeries ? 'TV Series' : 'Movie'}</Text>
                        </View>
                    </View>

                    {/* Quality Selector */}
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Select Quality</Text>
                        <View style={styles.qualityList}>
                            {QUALITY_OPTIONS.map(option => (
                                <TouchableOpacity
                                    key={option.label}
                                    style={[
                                        styles.qualityItem,
                                        selectedQuality === option.label && styles.qualityItemActive,
                                    ]}
                                    onPress={() => setSelectedQuality(option.label)}
                                    activeOpacity={0.8}
                                >
                                    <View style={styles.qualityRadio}>
                                        <View style={[
                                            styles.qualityRadioInner,
                                            selectedQuality === option.label && styles.qualityRadioInnerActive,
                                        ]} />
                                    </View>
                                    <View>
                                        <Text style={[
                                            styles.qualityLabel,
                                            selectedQuality === option.label && styles.qualityLabelActive,
                                        ]}>
                                            {option.label}
                                        </Text>
                                        <Text style={styles.qualitySize}>{option.size}</Text>
                                    </View>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>

                    {/* Movie Download Button */}
                    {!isSeries && (
                        <TouchableOpacity style={styles.downloadButton} onPress={handleDownloadMovie}>
                            <Download size={20} color="#ffffff" />
                            <Text style={styles.downloadButtonText}>Download Movie</Text>
                        </TouchableOpacity>
                    )}

                    {/* Series Season & Episodes */}
                    {isSeries && seriesDetails && (
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>
                                Seasons & Episodes
                                <Text style={styles.seasonCount}>
                                    {' '}{seriesDetails.number_of_seasons} Season{seriesDetails.number_of_seasons !== 1 ? 's' : ''}
                                </Text>
                            </Text>

                            {seriesDetails.seasons.map(season => (
                                <SeasonDownloadList
                                    key={season.id}
                                    season={season}
                                    contentId={contentId}
                                    expanded={!!expandedSeasons[season.season_number]}
                                    onToggle={() => toggleSeason(season.season_number)}
                                    selectedQuality={selectedQuality}
                                    onDownloadEpisode={handleDownloadEpisode}
                                />
                            ))}
                        </View>
                    )}
                </ScrollView>
            </SafeAreaView>
        </Modal>
    );
}

/* ─── Season Download Sub-component ─── */

interface SeasonDownloadListProps {
    season: SeasonInfo;
    contentId: number;
    expanded: boolean;
    onToggle: () => void;
    selectedQuality: QualityOption;
    onDownloadEpisode: (seasonNum: number, episodeNum: number, episodeName: string) => void;
}

function SeasonDownloadList({
    season,
    contentId,
    expanded,
    onToggle,
    selectedQuality,
    onDownloadEpisode,
}: SeasonDownloadListProps) {
    const { data: episodes = [], isLoading } = useSeasonEpisodes(contentId, season.season_number);

    return (
        <View style={styles.seasonItem}>
            <TouchableOpacity style={styles.seasonHeader} onPress={onToggle} activeOpacity={0.8}>
                <Image
                    source={{ uri: season.poster_path ? `https://image.tmdb.org/t/p/w200${season.poster_path}` : undefined }}
                    style={styles.seasonPoster}
                />
                <View style={styles.seasonInfo}>
                    <Text style={styles.seasonName}>{season.name}</Text>
                    <Text style={styles.episodeCount}>{season.episode_count} Episodes</Text>
                    {season.air_date && (
                        <Text style={styles.seasonAirDate}>Aired: {new Date(season.air_date).getFullYear()}</Text>
                    )}
                </View>
                {expanded ? (
                    <ChevronUp size={20} color="#9ca3af" />
                ) : (
                    <ChevronDown size={20} color="#9ca3af" />
                )}
            </TouchableOpacity>

            {expanded && (
                <View style={styles.episodesContainer}>
                    {isLoading ? (
                        <ActivityIndicator size="small" color="#ef4444" style={styles.loader} />
                    ) : (
                        <FlatList
                            data={episodes}
                            renderItem={({ item }) => (
                                <EpisodeDownloadItem
                                    episode={item}
                                    selectedQuality={selectedQuality}
                                    onDownload={() =>
                                        onDownloadEpisode(season.season_number, item.episode_number, item.name)
                                    }
                                />
                            )}
                            keyExtractor={item => `dl-ep-${item.id}`}
                            scrollEnabled={false}
                        />
                    )}
                </View>
            )}
        </View>
    );
}

/* ─── Episode Download Item ─── */

interface EpisodeDownloadItemProps {
    episode: EpisodeInfo;
    selectedQuality: QualityOption;
    onDownload: () => void;
}

function EpisodeDownloadItem({ episode, selectedQuality, onDownload }: EpisodeDownloadItemProps) {
    return (
        <View style={styles.episodeItem}>
            <Image
                source={{ uri: episode.still_path ? `https://image.tmdb.org/t/p/w200${episode.still_path}` : undefined }}
                style={styles.episodeThumb}
            />
            <View style={styles.episodeInfo}>
                <Text style={styles.episodeNumber}>E{episode.episode_number}</Text>
                <Text style={styles.episodeName} numberOfLines={1}>{episode.name}</Text>
                <Text style={styles.episodeOverview} numberOfLines={1}>{episode.overview}</Text>
            </View>
            <TouchableOpacity style={styles.episodeDownloadBtn} onPress={onDownload} activeOpacity={0.7}>
                <Download size={18} color="#ffffff" />
            </TouchableOpacity>
        </View>
    );
}

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#1f2937',
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    headerTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: '#ffffff',
    },
    closeBtn: {
        padding: 4,
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 40,
    },
    contentHeader: {
        flexDirection: 'row',
        gap: 16,
        marginBottom: 24,
    },
    poster: {
        width: 80,
        height: 120,
        borderRadius: 8,
        backgroundColor: '#374151',
    },
    contentInfo: {
        flex: 1,
        justifyContent: 'center',
    },
    title: {
        fontSize: 20,
        fontWeight: '700',
        color: '#ffffff',
        marginBottom: 6,
    },
    typeText: {
        fontSize: 14,
        color: '#9ca3af',
    },
    section: {
        marginBottom: 24,
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: '#ffffff',
        marginBottom: 14,
    },
    seasonCount: {
        fontSize: 14,
        fontWeight: '400',
        color: '#9ca3af',
    },
    qualityList: {
        gap: 10,
    },
    qualityItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        backgroundColor: '#1f2937',
        padding: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#1f2937',
    },
    qualityItemActive: {
        borderColor: '#e50914',
        backgroundColor: '#1f2937',
    },
    qualityRadio: {
        width: 22,
        height: 22,
        borderRadius: 100,
        borderWidth: 2,
        borderColor: '#6b7280',
        alignItems: 'center',
        justifyContent: 'center',
    },
    qualityRadioInner: {
        width: 12,
        height: 12,
        borderRadius: 100,
        backgroundColor: 'transparent',
    },
    qualityRadioInnerActive: {
        borderRadius: 100,
        backgroundColor: '#e50914',
    },
    qualityLabel: {
        fontSize: 16,
        fontWeight: '600',
        color: '#d1d5db',
    },
    qualityLabelActive: {
        color: '#ffffff',
    },
    qualitySize: {
        fontSize: 12,
        color: '#6b7280',
        marginTop: 2,
    },
    downloadButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#e50914',
        paddingVertical: 14,
        borderRadius: 10,
        gap: 8,
        marginBottom: 24,
    },
    downloadButtonText: {
        color: '#ffffff',
        fontWeight: '700',
        fontSize: 16,
    },
    seasonItem: {
        marginBottom: 12,
    },
    seasonHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#1f2937',
        borderRadius: 10,
        padding: 12,
        gap: 12,
    },
    seasonPoster: {
        width: 50,
        height: 75,
        borderRadius: 6,
        backgroundColor: '#374151',
    },
    seasonInfo: {
        flex: 1,
    },
    seasonName: {
        fontSize: 15,
        fontWeight: '600',
        color: '#ffffff',
    },
    episodeCount: {
        fontSize: 13,
        color: '#9ca3af',
        marginTop: 2,
    },
    seasonAirDate: {
        fontSize: 12,
        color: '#6b7280',
        marginTop: 4,
    },
    episodesContainer: {
        marginTop: 8,
    },
    loader: {
        paddingVertical: 16,
    },
    episodeItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
        backgroundColor: '#111827',
        borderRadius: 8,
        marginBottom: 8,
        gap: 10,
    },
    episodeThumb: {
        width: 80,
        height: 45,
        borderRadius: 4,
        backgroundColor: '#374151',
    },
    episodeInfo: {
        flex: 1,
    },
    episodeNumber: {
        fontSize: 11,
        color: '#9ca3af',
        fontWeight: '600',
    },
    episodeName: {
        fontSize: 13,
        fontWeight: '600',
        color: '#ffffff',
        marginTop: 1,
    },
    episodeOverview: {
        fontSize: 11,
        color: '#6b7280',
        marginTop: 2,
    },
    episodeDownloadBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#374151',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
