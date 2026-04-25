// import { downloadHLSAsMP4 } from '@/constants/Dowload';
import { Download, RefreshCw, X } from 'lucide-react-native';
import React, { useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Modal,
    SafeAreaView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from 'react-native';
import { WebView, WebViewNavigation } from 'react-native-webview';

interface VideoPlayerModalProps {
    visible: boolean;
    onClose: () => void;
    mediaType: 'movie' | 'tv';
    contentId: number;
    season?: number;
    episode?: number;
    title?: string;
}

const VIDEO_SOURCES = [
    // { id: 'netflix', name: 'Source 1', domain: 'https://vidsrc.ru' },
    { id: 'vidsrc', name: 'vsembed', domain: 'https://vsembed.ru/embed' },
    { id: 'vidzen', name: 'vidzen', domain: 'https://vidzen.fun' },
    // { id: 'vidsrcme', name: 'vidsrcme', domain: 'https://vidsrc-embed.ru/embed' },
    { id: 'videasy', name: 'videasy', domain: 'https://player.videasy.net' },
    { id: 'vaplyer', name: 'peachify', domain: 'https://peachify.top/embed' },
    // { id: 'vidapi', name: 'vidapi', domain: 'https:/vidapi.me/embed' },
    // { id: 'vidify', name: 'vidify', domain: 'https://player.vidify.top/embed' },
];

export default function VideoPlayerModal({
    visible,
    onClose,
    mediaType,
    contentId,
    season = 1,
    episode = 1,
    title = 'video'
}: VideoPlayerModalProps) {
    const [selectedSource, setSelectedSource] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [pendingM3U8, setPendingM3U8] = useState<string | null>(null);
    const webViewRef = useRef<WebView>(null);

    // const handleDownload = () => {
    //     if (!pendingM3U8) {
    //         Alert.alert('No stream detected', 'Please wait for the video to start playing before downloading.');
    //         return;
    //     }
    //     const fileName = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    //     downloadHLSAsMP4(pendingM3U8, fileName);
    //     Alert.alert('Download Started', `Saving as ${fileName}.mp4 in your Downloads folder.`);
    // };

    // Modern Chrome on Mac User Agent is often more "trusted" by these servers than mobile strings
    // const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
    const DESKTOP_UA = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

    const playerUrl = useMemo(() => {
        const base = VIDEO_SOURCES[selectedSource].domain;
        return mediaType === 'tv'
            ? `${base}/tv/${contentId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=8B5CF6&autoplay=true`
            : `${base}/movie/${contentId}?overlay=true&color=8B5CF6&autoplay=true`;
    }, [selectedSource, mediaType, contentId, season, episode]);

    const handleNavigationStateChange = (navState: WebViewNavigation) => {
        // Prevent the WebView from navigating away from the player domain
        // This stops many "pop-under" ads from hijacking the view
        const currentDomain = new URL(playerUrl).hostname;
        if (!navState.url.includes(currentDomain) && navState.url !== 'about:blank') {
            webViewRef.current?.stopLoading();
        }
    };

    console.log("Sours", selectedSource)
    const adKillerJS = `
(function() {
//  const sendToRN = (data) => {
//         window.ReactNativeWebView.postMessage(JSON.stringify(data));
//     };

//     // 1. Intercept XMLHttpRequest (Commonly used by players to fetch .m3u8)
//     const open = XMLHttpRequest.prototype.open;
//     XMLHttpRequest.prototype.open = function(method, url) {
//         if (url.includes('.m3u8') || url.includes('.mp4')) {
//             sendToRN({ type: 'VIDEO_URL', url: url });
//         }
//         return open.apply(this, arguments);
//     };

//     // 2. Intercept Fetch API
//     const originalFetch = window.fetch;
//     window.fetch = function() {
//         return originalFetch.apply(this, arguments).then((response) => {
//             if (response.url.includes('.m3u8') || response.url.includes('.mp4')) {
//                 sendToRN({ type: 'VIDEO_URL', url: response.url });
//             }
//             return response;
//         });
//     };

    const killOverlays = () => {
        // 1. Find all divs that are absolute/fixed and cover a large area
        document.querySelectorAll('div').forEach(el => {
            const style = window.getComputedStyle(el);
            if (
                (style.position === 'absolute' || style.position === 'fixed') &&
                parseInt(style.zIndex) > 100
            ) {
                // If it covers more than 50% of the screen, it's probably an ad overlay
                if (el.offsetWidth > window.innerWidth * 0.5) {
                    el.style.display='none';
                    el.style.pointerEvents = 'none'
                }
            }
        });

        // 2. Disable window.open so even if they bypass the overlay, 
        // the browser won't allow a new window to spawn.
        window.open = function() { return null; };
    };

    // Run immediately and then every 2 seconds to catch late-loading ads
    killOverlays();
    setInterval(killOverlays, 2000);

})();
true;
`;
    console.log("Player url", playerUrl)

    return (
        <Modal visible={visible} animationType="fade" presentationStyle="fullScreen">
            <SafeAreaView style={styles.container}>
                <View style={styles.header}>
                    <View style={styles.sourceList} className='w-[264px]'>
                        {VIDEO_SOURCES.map((source, index) => (
                            <TouchableOpacity
                                key={source.id}
                                style={[styles.sourceButton, selectedSource === index && styles.activeButton]}
                                onPress={() => setSelectedSource(index)}
                            >
                                <Text style={styles.buttonText}>{source.name}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    <View style={styles.controls}>
                        {/* <TouchableOpacity>
                            <Download size={22} color={pendingM3U8 ? '#fff' : '#666'} />
                        </TouchableOpacity> */}
                        <TouchableOpacity onPress={() => webViewRef.current?.reload()} style={{ marginLeft: 15 }}>
                            <RefreshCw size={22} color="#fff" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={onClose} style={{ marginLeft: 15 }}>
                            <X size={28} color="#fff" />
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.playerContainer}>
                    <WebView
                        ref={webViewRef}
                        source={{ uri: playerUrl }}
                        originWhitelist={['*']}
                        domStorageEnabled={true}
                        javaScriptEnabled={true}
                        allowsInlineMediaPlayback={true}
                        style={styles.webview}
                        onLoadStart={() => setIsLoading(true)}
                        onLoadEnd={() => setIsLoading(false)}
                        onNavigationStateChange={handleNavigationStateChange}
                        allowsFullscreenVideo
                        mediaPlaybackRequiresUserAction={false}
                        mixedContentMode='always'
                        userAgent="Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1r"
                        injectedJavaScript={playerUrl.includes('vidzen') ? '' : adKillerJS}
                        androidLayerType='hardware'
                    // onMessage={async (e) => {
                    //     try {
                    //         const data = JSON.parse(e.nativeEvent.data)
                    //         if (data.type === 'VIDEO_URL') {
                    //             const videoUrl = data.url;
                    //             console.log("🚀 Master URL found:", videoUrl);

                    //             // 1. Fetch the manifest content
                    //             const response = await fetch(videoUrl);
                    //             const manifestText = await response.text();

                    //             // 2. Simple parsing logic for Qualities
                    //             const lines = manifestText.split('\n');
                    //             let availableQualities: { label: string; resolution: string; url: string }[] = [];

                    //             lines.forEach((line, index) => {
                    //                 if (line.includes('RESOLUTION=')) {
                    //                     // Extract resolution (e.g., 1280x720)
                    //                     const resMatch = line.match(/RESOLUTION=(\d+x\d+)/);
                    //                     const resolution = resMatch ? resMatch[1] : 'Unknown';

                    //                     // The actual URL for this quality is usually on the next line
                    //                     let streamUrl = lines[index + 1].trim();

                    //                     // 3. Handle Relative URLs (Common in HLS)
                    //                     if (streamUrl && !streamUrl.startsWith('http')) {
                    //                         const baseUrl = videoUrl.substring(0, videoUrl.lastIndexOf('/') + 1);
                    //                         streamUrl = baseUrl + streamUrl;
                    //                     }

                    //                     availableQualities.push({
                    //                         label: resolution.split('x')[1] + 'p', // e.g., "720p"
                    //                         resolution: resolution,
                    //                         url: streamUrl
                    //                     });
                    //                 }
                    //             });

                    //             if (availableQualities.length > 0) {
                    //                 console.log("📊 Available Qualities found:");
                    //                 availableQualities.forEach(q => console.log(`- ${q.label}: ${q.url}`));
                    //                 // Pick the highest quality for download
                    //                 setPendingM3U8(availableQualities[availableQualities.length - 1].url);
                    //             } else {
                    //                 console.log("ℹ️ Single-stream detected. Using default URL.");
                    //                 setPendingM3U8(videoUrl);
                    //             }
                    //         }
                    //     } catch (err) {
                    //         console.log("Error parsing manifest:", err);
                    //     }
                    // }}
                    // onShouldStartLoadWithRequest={(request) => {
                    //     const { url } = request;

                    //     // Check if the URL is a direct video file or manifest
                    //     if (url.includes('.m3u8') || url.includes('.mp4')) {
                    //         console.log("Detected Video URL:", url);
                    //         // Trigger your download logic here!
                    //         return false; // Stop the webview from "navigating" to the raw file
                    //     }
                    //     return true;
                    // }}
                    />
                    {isLoading && (
                        <View style={styles.loader}>
                            <ActivityIndicator size="large" color="#e50914" />
                        </View>
                    )}
                </View>
            </SafeAreaView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    header: {
        flexDirection: 'row',
        padding: 15,
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#121212'
    },
    sourceList: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    sourceButton: { padding: 8, borderRadius: 5, backgroundColor: '#333' },
    activeButton: { backgroundColor: '#e50914' },
    buttonText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
    controls: { flexDirection: 'column', alignItems: 'center', gap:13, justifyContent: 'center' },
    playerContainer: { flex: 1 },
    webview: { width: '100%', height: 300 },
    loader: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' }
});
