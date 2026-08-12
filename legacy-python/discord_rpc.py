#!/usr/bin/env python3
"""
Discord Rich Presence Manager for Poker Analyzer
Integrates Discord RPC to show poker analysis status
"""

import time
import threading
from pypresence import Presence

class DiscordRPC:
    def __init__(self, client_id: str):
        """Initialize Discord RPC"""
        self.client_id = client_id
        self.rpc = None
        self.connected = False
        self.status_thread = None
        self.running = False
        
        # Default presence data
        self.default_state = "Cheating in Poker"
        self.default_details = None  # Changed to None to avoid duplication
        self.large_image = "poker_icon"  # You'll need to upload this to Discord
        self.large_text = "Poker Analyzer"
        
    def connect(self):
        """Connect to Discord"""
        try:
            self.rpc = Presence(self.client_id)
            self.rpc.connect()
            self.connected = True
            print("✅ Connected to Discord RPC")
            
            # Set initial presence
            self.update_presence()
            
            # Start status update thread
            self.running = True
            self.status_thread = threading.Thread(target=self._status_updater, daemon=True)
            self.status_thread.start()
            
            return True
            
        except Exception as e:
            print(f"❌ Failed to connect to Discord RPC: {e}")
            self.connected = False
            return False
    
    def disconnect(self):
        """Disconnect from Discord"""
        try:
            self.running = False
            if self.status_thread:
                self.status_thread.join(timeout=1)
            
            if self.rpc and self.connected:
                self.rpc.close()
                print("✅ Disconnected from Discord RPC")
            
            self.connected = False
            
        except Exception as e:
            print(f"❌ Error disconnecting from Discord RPC: {e}")
    
    def update_presence(self, details=None, state=None, large_image=None, large_text=None, buttons=None):
        """Update Discord presence"""
        if not self.connected or not self.rpc:
            return False
        
        try:
            presence_data = {
                "details": details or self.default_details,
                "state": state or self.default_state,
                "start": int(time.time()),
            }
            
            # Only add image if it's explicitly provided and valid
            # Remove default image to avoid silent failures
            if large_image and large_image != "poker_icon":
                presence_data["large_image"] = large_image
                presence_data["large_text"] = large_text or self.large_text
            
            # Add buttons if provided
            if buttons is None:
                # Default buttons (Discord allows up to 2 buttons)
                buttons = [
                    {
                        "label": "Join Freeware",
                        "url": "https://discord.gg/freeware"
                    },
                    {
                        "label": "freeware twitter",
                        "url": "https://x.com/yuhgoslavia"
                    }
                ]
            
            if buttons:
                presence_data["buttons"] = buttons
            
            print(f"🔍 Sending RPC update: {presence_data}")  # Debug info
            self.rpc.update(**presence_data)
            return True
            
        except Exception as e:
            print(f"❌ Failed to update Discord presence: {e}")
            return False
    
    def update_analyzing_status(self, hand_type="Unknown", risk_level="balanced"):
        """Update presence when analyzing"""
        details = f"Analyzing {hand_type}"
        state = f"Risk: {risk_level.title()} | Cheating in Poker"
        
        self.update_presence(details=details, state=state)
    
    def update_idle_status(self):
        """Update presence when idle"""
        details = None  # Don't show details to avoid duplication
        state = "Cheating in Poker"
        
        self.update_presence(details=details, state=state)
    
    def update_round_status(self, hole_cards=None, action="Waiting"):
        """Update presence during a poker round"""
        if hole_cards:
            details = f"Playing: {hole_cards}"
        else:
            details = "In poker round"
        
        state = f"{action} | Cheating in Poker"
        
        self.update_presence(details=details, state=state)
    
    def _status_updater(self):
        """Background thread to keep RPC connection alive"""
        while self.running and self.connected:
            try:
                time.sleep(15)  # Update every 15 seconds to keep connection alive
                if self.connected and self.rpc:
                    # Just update timestamp to keep connection active
                    pass
                    
            except Exception as e:
                print(f"❌ RPC status updater error: {e}")
                break
    
    def set_custom_status(self, details, state, buttons=None):
        """Set a completely custom status"""
        self.update_presence(details=details, state=state, buttons=buttons)

# Test function
def test_discord_rpc():
    """Test Discord RPC functionality"""
    try:
        # Test with the provided application ID
        rpc = DiscordRPC("1378963654086758552")
        
        if rpc.connect():
            print("🎮 Testing Discord RPC...")
            
            # Test different statuses
            time.sleep(2)
            rpc.update_analyzing_status("Pocket Aces", "aggressive")
            
            time.sleep(3)
            rpc.update_round_status("A♠ K♦", "Raising")
            
            time.sleep(3)
            rpc.update_idle_status()
            
            time.sleep(3)
            rpc.disconnect()
            
        else:
            print("❌ Failed to connect to Discord")
            
    except Exception as e:
        print(f"❌ Discord RPC test failed: {e}")

if __name__ == "__main__":
    test_discord_rpc() 