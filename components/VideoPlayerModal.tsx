import { RefreshCw, X } from 'lucide-react-native';
import React, { useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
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
}

const VIDEO_SOURCES = [
    // { id: 'netflix', name: 'Source 1', domain: 'https://vidsrc.ru' },
    { id: 'vidsrc', name: 'Source 1', domain: 'https://vidsrc.ru' },
    { id: 'vidzen', name: 'Source 2', domain: 'https://vidzen.fun' },
    { id: 'videasy', name: 'Source 3', domain: 'https://player.videasy.net' },
    { id: 'vidplus', name: 'Source 4', domain: 'https://player.vidplus.to/embed' },
    { id: 'vaplyer', name: 'Source 5', domain: 'https://peachify.top/embed' },
    { id: 'vidcore', name: 'Source 6', domain: 'https://vidcore.net' },
];

export default function VideoPlayerModal({
    visible,
    onClose,
    mediaType,
    contentId,
    season = 1,
    episode = 1
}: VideoPlayerModalProps) {
    const [selectedSource, setSelectedSource] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const webViewRef = useRef<WebView>(null);

    // Modern Chrome on Mac User Agent is often more "trusted" by these servers than mobile strings
    const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

    const playerUrl = useMemo(() => {
        const base = VIDEO_SOURCES[selectedSource].domain;
        return mediaType === 'tv'
            ? `${base}/tv/${contentId}/${season}/${episode}`
            : `${base}/movie/${contentId}`;
    }, [selectedSource, mediaType, contentId, season, episode]);

    // Simple script to attempt to hide common ad overlays inside the iframe
    const injectedJS = `
        (function() {
            const style = document.createElement('style');
            style.innerHTML = '.ad-unit, #pop-overlay, .overlay { display: none !important; }';
            document.head.appendChild(style);
        })();
        true;
    `;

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
                        <TouchableOpacity onPress={() => webViewRef.current?.reload()}>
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
                        userAgent={DESKTOP_UA}
                        injectedJavaScript={adKillerJS}
                        // onShouldStartLoadWithRequest={(request) => {
                        //     const { url } = request;
                            
                        //     const AllowedDomains = [
                        //         'vidsrc.ru', 'vidcore.net', 'vidsrc.xyz', 'vidsrc.stream', 'vidzen.fun', 'videasy.net', 'vidplus.net', 'peachify.top'
                        //     ]

                        //     // 1. Allow the main video player domains
                        //     const isAllowed = AllowedDomains.some(domain=>url.includes(domain)) || url === 'about:blank' || url.startsWith('blob:')

                        //     if (isAllowed) {
                        //         return true;
                        //     }

                        //     // 2. Block everything else (this stops the ad from opening)
                        //     console.log("🚫 Blocked Ad Navigation:", url);
                        //     return false;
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
    sourceList: { flexDirection: 'row', flexWrap : 'wrap', gap: 10 },
    sourceButton: { padding: 8, borderRadius: 5, backgroundColor: '#333' },
    activeButton: { backgroundColor: '#e50914' },
    buttonText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
    controls: { flexDirection: 'row', alignItems: 'center' },
    playerContainer: { flex: 1 },
    webview: { flex: 1, backgroundColor: '#000' },
    loader: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000' }
});
