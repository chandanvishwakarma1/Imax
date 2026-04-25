import { Tabs } from 'expo-router'
import { Home, Search, Tv, Sparkles, Download } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export default function TabLayout() {
  const insets = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: 'red',
        headerTitleStyle: {
          fontWeight: "600",
        },
        headerShadowVisible: false,
        
        tabBarStyle: {
          backgroundColor: "#000",
          borderTopWidth: 1,
          paddingTop: 6,
          paddingBottom: insets.bottom,
          height: 60 + insets.bottom,
        }
      }}
    >
      <Tabs.Screen name='index' options={{
        title: "Home",
        tabBarIcon: ({ color, size }) => (
          <Home size={size} color={color} />
        )
      }}>
      </Tabs.Screen>
      <Tabs.Screen name='kdrama' options={{
        title: "K-Drama",
        tabBarIcon: ({ color, size }) => (
          <Tv size={size} color={color} />
        )
      }}>
      </Tabs.Screen>
      <Tabs.Screen name='anime' options={{
        title: "Anime",
        tabBarIcon: ({ color, size }) => (
          <Sparkles size={size} color={color} />
        )
      }}>
      </Tabs.Screen>
      <Tabs.Screen name='downloads' options={{
        title: "Downloads",
        tabBarIcon: ({ color, size }) => (
          <Download size={size} color={color} />
        )
      }}>
      </Tabs.Screen>
      <Tabs.Screen name='search' options={{
        title: "Search",
        tabBarIcon: ({ color, size }) => (
          <Search size={size} color={color} />
        )
      }}>
      </Tabs.Screen>
    </Tabs>
  )
}
