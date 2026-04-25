import { ContentItem } from '@/api/getProviders';
import { LinearGradient } from 'expo-linear-gradient';
import { Play, Info, Star, Calendar, Film, Tv } from 'lucide-react-native';
import React from 'react';
import {
    Dimensions,
    ImageBackground,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

const { width } = Dimensions.get('window');
const HERO_HEIGHT = 420;

interface HeroBannerProps {
    item?: ContentItem | null;
    onPress?: (item: ContentItem) => void;
    onPlay?: (item: ContentItem) => void;
}

export default function HeroBanner({ item, onPress, onPlay }: HeroBannerProps) {
    if (!item) return null;

    const title = item.media_type === 'movie' ? item.title : item.name;
    const date = item.media_type === 'movie' ? item.release_date : item.first_air_date;
    const year = date ? date.split('-')[0] : 'N/A';
    const backdropUrl = item.poster_path
        ? `https://image.tmdb.org/t/p/w780${item.poster_path}`
        : undefined;

    return (
        <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => onPress?.(item)}
            style={styles.container}
        >
            <ImageBackground
                source={{ uri: backdropUrl }}
                style={styles.backdrop}
                resizeMode="cover"
            >
                {/* Top-to-bottom gradient for text readability */}
                <LinearGradient
                    colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.7)', '#000000']}
                    locations={[0, 0.4, 0.75, 1]}
                    style={styles.gradient}
                />

                <View style={styles.content}>
                    {/* Meta row */}
                    <View style={styles.metaRow}>
                        <View style={styles.metaBadge}>
                            <Star size={12} color="#fbbf24" fill="#fbbf24" />
                            <Text style={styles.metaText}>{item.vote_average.toFixed(1)}</Text>
                        </View>
                        <View style={styles.metaBadge}>
                            <Calendar size={12} color="#9ca3af" />
                            <Text style={styles.metaText}>{year}</Text>
                        </View>
                        <View style={styles.metaBadge}>
                            {item.media_type === 'movie' ? (
                                <Film size={12} color="#9ca3af" />
                            ) : (
                                <Tv size={12} color="#9ca3af" />
                            )}
                            <Text style={styles.metaText}>
                                {item.media_type === 'movie' ? 'Movie' : 'Series'}
                            </Text>
                        </View>
                    </View>

                    {/* Title */}
                    <Text style={styles.title} numberOfLines={2}>
                        {title}
                    </Text>

                    {/* Overview */}
                    <Text style={styles.overview} numberOfLines={3}>
                        {item.overview}
                    </Text>

                    {/* Actions */}
                    <View style={styles.actions}>
                        <TouchableOpacity
                            style={styles.playButton}
                            activeOpacity={0.8}
                            onPress={() => onPlay?.(item)}
                        >
                            <Play size={18} color="#000000" fill="#000000" />
                            <Text style={styles.playText}>Watch Now</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.infoButton}
                            activeOpacity={0.8}
                            onPress={() => onPress?.(item)}
                        >
                            <Info size={18} color="#ffffff" />
                            <Text style={styles.infoText}>More Info</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </ImageBackground>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    container: {
        width: width,
        height: HERO_HEIGHT,
    },
    backdrop: {
        width: '100%',
        height: '100%',
    },
    gradient: {
        ...StyleSheet.absoluteFillObject,
    },
    content: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        padding: 20,
        paddingBottom: 28,
    },
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
    },
    metaBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: 'rgba(0,0,0,0.5)',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 4,
    },
    metaText: {
        fontSize: 12,
        color: '#d1d5db',
        fontWeight: '600',
    },
    title: {
        fontSize: 30,
        fontWeight: '900',
        color: '#ffffff',
        marginBottom: 8,
        textShadowColor: 'rgba(0,0,0,0.5)',
        textShadowOffset: { width: 0, height: 2 },
        textShadowRadius: 4,
    },
    overview: {
        fontSize: 13,
        color: '#d1d5db',
        lineHeight: 20,
        marginBottom: 16,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    playButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: 6,
        gap: 6,
        minWidth: 130,
    },
    playText: {
        color: '#000000',
        fontWeight: '700',
        fontSize: 14,
    },
    infoButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(55,65,81,0.8)',
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: 6,
        gap: 6,
        minWidth: 130,
    },
    infoText: {
        color: '#ffffff',
        fontWeight: '700',
        fontSize: 14,
    },
});
