import { ContentItem, SeasonInfo, EpisodeInfo, CastMember } from '@/api/getProviders';
import { useTVSeriesDetails, useSeasonEpisodes, useContentCredits } from '@/hooks/useProviders';
import VideoPlayerModal from '@/components/VideoPlayerModal';
import DownloadModal from '@/components/DownloadModal';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Calendar, ChevronDown, ChevronUp, Film, Globe, Play, Star, Tv, Clock, Users, ArrowDown } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import {
    ActivityIndicator,
    Dimensions,
    FlatList,
    Image,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from 'react-native';

const { width } = Dimensions.get('window');
const POSTER_WIDTH = width;
const POSTER_HEIGHT = width * 1.5;

// Genre names lookup
const GENRE_NAMES: Record<number, string> = {
    28: 'Action',
    12: 'Adventure',
    16: 'Animation',
    35: 'Comedy',
    80: 'Crime',
    99: 'Documentary',
    18: 'Drama',
    10751: 'Family',
    14: 'Fantasy',
    36: 'History',
    27: 'Horror',
    10402: 'Music',
    9648: 'Mystery',
    10749: 'Romance',
    878: 'Science Fiction',
    10770: 'TV Movie',
    53: 'Thriller',
    10752: 'War',
    37: 'Western',
};

export default function ContentDetail() {
    const router = useRouter();
    const params = useLocalSearchParams();

    const [activeEpisode, setActiveEpisode] = useState({ season: 1, episode: 1 });

    // Parse content from params
    const content: ContentItem = params.content ? JSON.parse(params.content as string) : null;

    const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});
    const [playerVisible, setPlayerVisible] = useState(false);
    const [playerUrl, setPlayerUrl] = useState('');
    const [downloadModalVisible, setDownloadModalVisible] = useState(false);

    // Fetch TV series details for shows
    const isSeries = content?.media_type === 'tv';
    const {
        data: seriesDetails,
        isLoading: seriesLoading,
        isError: seriesError
    } = useTVSeriesDetails(isSeries ? content.id : 0);

    const handleWatchEpisode = (seasonNum: number, episodeNum: number) => {
        setActiveEpisode({ season: seasonNum, episode: episodeNum });
        setPlayerVisible(true);
    };

    const handleMainWatchPress = () => {
        if (isSeries) {
            // Automatically start the first episode or resume where they left off
            handleWatchEpisode(1, 1);
        } else {
            setPlayerVisible(true);
        }
    };

    const toggleSeason = useCallback((seasonNumber: number) => {
        setExpandedSeasons(prev => ({
            ...prev,
            [seasonNumber]: !prev[seasonNumber]
        }));
    }, []);

    const watchContent = useCallback(() => {
        const contentId = content.id;
        const mediaType = content.media_type === 'movie' ? 'movie' : 'tv';
        // Use vidsrc.net which doesn't have Cloudflare restrictions
        const playerUrl = `https://vidsrc.ru/embed/${mediaType}/${contentId}`;

        setPlayerUrl(playerUrl);
        setPlayerVisible(true);
    }, [content]);

    const closePlayer = useCallback(() => {
        setPlayerVisible(false);
        setPlayerUrl('');
    }, []);

    const getGenres = useCallback(() => {
        if (isSeries && seriesDetails?.genres) {
            return seriesDetails.genres.map(g => g.name).join(' • ');
        }
        return content.genre_ids
            .map(id => GENRE_NAMES[id])
            .filter(Boolean)
            .join(' • ');
    }, [content, isSeries, seriesDetails]);

    const getYear = useCallback(() => {
        const date = content.media_type === 'movie' ? content.release_date : content.first_air_date;
        return date ? date.split('-')[0] : 'N/A';
    }, [content]);

    const getRuntime = useCallback(() => {
        if (isSeries && seriesDetails?.episode_run_time && seriesDetails.episode_run_time.length > 0) {
            return `${seriesDetails.episode_run_time[0]} min`;
        }
        return 'N/A';
    }, [isSeries, seriesDetails]);

    if (!content) {
        return (
            <View style={styles.centerContainer}>
                <Text style={styles.errorText}>Content not found</Text>
                <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
                    <Text style={styles.backButtonText}>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    const title = content.media_type === 'movie' ? content.title : (content.name || content.title);

    // Cast section component
    const CastSection = () => {
        const { data: cast = [], isLoading, isError } = useContentCredits(content.id, content.media_type);

        if (isLoading) {
            return (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="small" color="#ef4444" />
                </View>
            );
        }

        if (isError || cast.length === 0) {
            return null;
        }

        return (
            <View style={styles.castContainer}>
                <Text style={styles.sectionTitle}>
                    <Users size={20} color="#ffffff" style={styles.castIcon} /> Cast
                </Text>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.castList}
                >
                    {cast.map((person) => (
                        <View key={person.id} style={styles.castItem}>
                            <Image
                                source={{ uri: person.profile_path ? `https://image.tmdb.org/t/p/w200${person.profile_path}` : undefined }}
                                style={styles.castImage}
                            />
                            <Text style={styles.castName} numberOfLines={2}>{person.name}</Text>
                            {person.character && (
                                <Text style={styles.castCharacter} numberOfLines={1}>{person.character}</Text>
                            )}
                        </View>
                    ))}
                </ScrollView>
            </View>
        );
    };
    
    // SeasonList component to render episodes for a season
    const SeasonList = ({ season }: { season: SeasonInfo }) => {
        const { data: episodes = [], isLoading } = useSeasonEpisodes(content.id, season.season_number);

        if (isLoading) {
            return (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="small" color="#ef4444" />
                </View>
            );
        }

        const handleEpisodePress = (episodeNum: number) => {
            handleWatchEpisode(season.season_number, episodeNum);
        };

        return (
            <FlatList
                data={episodes}
                renderItem={({ item }) => (
                    <TouchableOpacity 
                        style={styles.episodeItem} 
                        activeOpacity={0.7}
                        onPress={() => handleEpisodePress(item.episode_number)}
                    >
                        <Image
                            source={{ uri: item.still_path ? `https://image.tmdb.org/t/p/w200${item.still_path}` : undefined }}
                            style={styles.episodeThumb}
                        />
                        <View style={styles.episodeInfo}>
                            <View style={styles.episodeHeader}>
                                <Text style={styles.episodeNumber}>E{item.episode_number}</Text>
                                <Play size={14} color="#ef4444" fill="#ef4444" />
                            </View>
                            <Text style={styles.episodeName}>{item.name}</Text>
                            <Text style={styles.episodeOverview} numberOfLines={2}>{item.overview}</Text>
                            <View style={styles.episodeMeta}>
                                <Star size={12} color="#fbbf24" fill="#fbbf24" />
                                <Text style={styles.episodeRating}>{item.vote_average.toFixed(1)}</Text>
                                {item.air_date && (
                                    <>
                                        <Calendar size={12} color="#9ca3af" style={styles.episodeDateIcon} />
                                        <Text style={styles.episodeAirDate}>{item.air_date}</Text>
                                    </>
                                )}
                            </View>
                        </View>
                    </TouchableOpacity>
                )}
                keyExtractor={(item) => `ep-${item.id}`}
                scrollEnabled={false}
            />
        );
    };

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                {/* Hero Poster */}
                <View style={styles.posterContainer}>
                    <Image
                        source={{ uri: `https://image.tmdb.org/t/p/w780${content.poster_path}` }}
                        style={styles.poster}
                        resizeMode="cover"
                    />

                    {/* Gradient Overlay */}
                    <LinearGradient
                        colors={['transparent', 'rgba(0,0,0,0.8)', '#000000']}
                        locations={[0, 0.7, 1]}
                        style={styles.posterGradient}
                    />

                    {/* Back Button */}
                    <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
                        <ArrowLeft size={24} color="#ffffff" />
                    </TouchableOpacity>
                    {/* <TouchableOpacity style={styles.downBtn} onPress={() => setDownloadModalVisible(true)}>
                        <ArrowDown size={24} color="#ffffff" />
                    </TouchableOpacity> */}
                </View>


                {/* Content Info */}
                <View style={styles.contentInfo}>
                    {/* Title */}
                    <Text style={styles.title}>{title}</Text>

                    {/* Meta Row */}
                    <View style={styles.metaRow}>
                        <View style={styles.metaItem}>
                            <Calendar size={14} color="#9ca3af" />
                            <Text style={styles.metaText}>{getYear()}</Text>
                        </View>
                        <View style={styles.metaItem}>
                            <Globe size={14} color="#9ca3af" />
                            <Text style={styles.metaText}>English</Text>
                        </View>
                        <View style={styles.metaItem}>
                            <Star size={14} color="#fbbf24" fill="#fbbf24" />
                            <Text style={styles.ratingText}>{content.vote_average.toFixed(1)}</Text>
                        </View>
                        <View style={styles.metaItem}>
                            {isSeries ? <Tv size={14} color="#9ca3af" /> : <Film size={14} color="#9ca3af" />}
                            <Text style={styles.metaText}>{isSeries ? 'Series' : 'Movie'}</Text>
                        </View>
                        {isSeries && (
                            <View style={styles.metaItem}>
                                <Clock size={14} color="#9ca3af" />
                                <Text style={styles.metaText}>{getRuntime()}</Text>
                            </View>
                        )}
                    </View>

                    {/* Genres */}
                    <Text style={styles.genres}>{getGenres()}</Text>

                    {/* Watch Button */}
                    <TouchableOpacity style={styles.watchButton} onPress={watchContent}>
                        <Play size={20} color="#000000" fill="#000000" />
                        <Text style={styles.watchText}>Watch Now</Text>
                    </TouchableOpacity>

                    {/* Description */}
                    <View style={styles.descriptionContainer}>
                        <Text style={styles.sectionTitle}>Overview</Text>
                        <Text style={styles.description}>{content.overview}</Text>
                    </View>

                    {/* Cast */}
                    <CastSection />

                    {/* Seasons (only for series) */}
                    {isSeries && (
                        <View style={styles.seasonsContainer}>
                            <Text style={styles.sectionTitle}>
                                Seasons & Episodes
                                {seriesDetails && (
                                    <Text style={styles.seasonCount}>
                                        {' '}{seriesDetails.number_of_seasons} Season{seriesDetails.number_of_seasons !== 1 ? 's' : ''}
                                    </Text>
                                )}
                            </Text>

                            {seriesLoading ? (
                                <View style={styles.loadingContainer}>
                                    <ActivityIndicator size="large" color="#ef4444" />
                                </View>
                            ) : seriesError || !seriesDetails ? (
                                <View style={styles.centerContainer}>
                                    <Text style={styles.errorText}>Failed to load seasons</Text>
                                </View>
                            ) : seriesDetails.seasons.length === 0 ? (
                                <View style={styles.centerContainer}>
                                    <Text style={styles.emptyText}>No seasons available</Text>
                                </View>
                            ) : (
                                seriesDetails.seasons.map(season => (
                                    <View key={season.id} style={styles.seasonItem}>
                                        <TouchableOpacity
                                            style={styles.seasonHeader}
                                            onPress={() => toggleSeason(season.season_number)}
                                        >
                                            <Image
                                                source={{ uri: season.poster_path ? `https://image.tmdb.org/t/p/w200${season.poster_path}` : undefined }}
                                                style={styles.seasonPoster}
                                            />
                                            <View style={styles.seasonInfo}>
                                                <Text style={styles.seasonName}>{season.name}</Text>
                                                <Text style={styles.episodeCount}>{season.episode_count} Episodes</Text>
                                                {season.air_date && (
                                                    <Text style={styles.seasonAirDate}>
                                                        Aired: {new Date(season.air_date).getFullYear()}
                                                    </Text>
                                                )}
                                            </View>
                                            {expandedSeasons[season.season_number] ? (
                                                <ChevronUp size={20} color="#9ca3af" />
                                            ) : (
                                                <ChevronDown size={20} color="#9ca3af" />
                                            )}
                                        </TouchableOpacity>

                                        {/* Episodes */}
                                        {expandedSeasons[season.season_number] && (
                                            <View style={styles.episodesContainer}>
                                                <SeasonList season={season} />
                                            </View>
                                        )}
                                    </View>
                                ))
                            )}
                        </View>
                    )}
                </View>
            </ScrollView>

            {/* Video Player Modal */}
            <VideoPlayerModal
                visible={playerVisible}
                onClose={closePlayer}
                mediaType={content.media_type}
                contentId={content.id}
                title={title}
            />

            {/* Download Modal */}
            <DownloadModal
                visible={downloadModalVisible}
                onClose={() => setDownloadModalVisible(false)}
                contentId={content.id}
                title={title}
                posterPath={content.poster_path}
                isSeries={isSeries}
                seriesDetails={seriesDetails}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#000000',
    },
    posterContainer: {
        position: 'relative',
        width: POSTER_WIDTH,
        height: POSTER_HEIGHT,
    },
    poster: {
        width: '100%',
        height: '100%',
    },
    posterGradient: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: '50%',
    },
    backBtn: {
        position: 'absolute',
        top: 20,
        left: 16,
        padding: 8,
        backgroundColor: 'rgba(0,0,0,0.5)',
        borderRadius: 20,
    },
    downBtn: {
        position: 'absolute',
        top: 20,
        right: 16,
        padding: 8,
        backgroundColor: 'rgba(0,0,0,0.5)',
        borderRadius: 20,
    },
    contentInfo: {
        paddingHorizontal: 16,
        paddingBottom: 32,
        marginTop: -80,
        position: 'relative',
        zIndex: 10,
    },
    title: {
        fontSize: 28,
        fontWeight: '900',
        color: '#ffffff',
        marginBottom: 12,
    },
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 16,
        marginBottom: 12,
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    metaText: {
        fontSize: 14,
        color: '#9ca3af',
    },
    ratingText: {
        fontSize: 14,
        color: '#fbbf24',
        fontWeight: '700',
    },
    genres: {
        fontSize: 14,
        color: '#d1d5db',
        marginBottom: 20,
    },
    watchButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        paddingVertical: 14,
        borderRadius: 8,
        marginBottom: 24,
        gap: 8,
    },
    watchText: {
        color: '#000000',
        fontWeight: '700',
        fontSize: 16,
    },
    sectionTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: '#ffffff',
        marginBottom: 12,
    },
    seasonCount: {
        fontSize: 14,
        fontWeight: '400',
        color: '#9ca3af',
    },
    descriptionContainer: {
        marginBottom: 24,
    },
    description: {
        fontSize: 14,
        color: '#d1d5db',
        lineHeight: 22,
    },
    seasonsContainer: {
        marginTop: 8,
    },
    seasonItem: {
        marginBottom: 16,
    },
    seasonHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#1f2937',
        borderRadius: 8,
        padding: 12,
        gap: 12,
    },
    seasonPoster: {
        width: 60,
        height: 90,
        borderRadius: 6,
        backgroundColor: '#374151',
    },
    seasonInfo: {
        flex: 1,
    },
    seasonName: {
        fontSize: 16,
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
    episodeItem: {
        flexDirection: 'row',
        padding: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#1f2937',
        gap: 12,
    },
    episodeThumb: {
        width: 120,
        height: 68,
        borderRadius: 6,
        backgroundColor: '#374151',
    },
    episodeInfo: {
        flex: 1,
    },
    episodeHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    episodeNumber: {
        fontSize: 12,
        color: '#9ca3af',
        fontWeight: '600',
    },
    episodeName: {
        fontSize: 14,
        fontWeight: '600',
        color: '#ffffff',
        marginTop: 2,
    },
    episodeOverview: {
        fontSize: 12,
        color: '#9ca3af',
        marginTop: 4,
        lineHeight: 16,
    },
    episodeMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
        gap: 8,
        flexWrap: 'wrap',
    },
    episodeRating: {
        fontSize: 12,
        color: '#fbbf24',
        fontWeight: '600',
    },
    episodeDateIcon: {
        marginLeft: 4,
    },
    episodeAirDate: {
        fontSize: 12,
        color: '#6b7280',
    },
    loadingContainer: {
        paddingVertical: 20,
        alignItems: 'center',
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 32,
        backgroundColor: '#000000',
    },
    errorText: {
        fontSize: 16,
        color: '#ef4444',
        marginBottom: 16,
    },
    emptyText: {
        fontSize: 16,
        color: '#6b7280',
        textAlign: 'center',
    },
    backButton: {
        backgroundColor: '#e50914',
        paddingHorizontal: 24,
        paddingVertical: 10,
        borderRadius: 8,
    },
    backButtonText: {
        color: '#ffffff',
        fontWeight: '600',
    },
    castContainer: {
        marginBottom: 24,
    },
    castIcon: {
        marginRight: 8,
    },
    castList: {
        paddingHorizontal: 16,
        gap: 16,
    },
    castItem: {
        alignItems: 'center',
        width: 80,
    },
    castImage: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: '#374151',
        marginBottom: 8,
    },
    castName: {
        fontSize: 12,
        fontWeight: '600',
        color: '#ffffff',
        textAlign: 'center',
        lineHeight: 16,
    },
    castCharacter: {
        fontSize: 11,
        color: '#9ca3af',
        textAlign: 'center',
        marginTop: 2,
    },
});
