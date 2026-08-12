import mss
import numpy as np
from PIL import Image
import os
from datetime import datetime
from typing import Tuple
import threading

class ScreenshotCapture:
    def __init__(self):
        self.screenshots_dir = "screenshots"
        
        # Create screenshots directory if it doesn't exist
        if not os.path.exists(self.screenshots_dir):
            os.makedirs(self.screenshots_dir)
    
    def _get_sct(self):
        """Get a new MSS instance to avoid threading issues"""
        return mss.mss()
    
    def capture_region(self, left: int, top: int, right: int, bottom: int, 
                      save_path: str = None) -> str:
        """
        Capture a specific region of the screen
        
        Args:
            left: Left coordinate
            top: Top coordinate  
            right: Right coordinate
            bottom: Bottom coordinate
            save_path: Optional custom save path
            
        Returns:
            Path to the saved screenshot
        """
        try:
            # Create a new MSS instance for this capture to avoid threading issues
            with self._get_sct() as sct:
                # Define the region to capture
                monitor = {
                    "left": left,
                    "top": top,
                    "width": right - left,
                    "height": bottom - top
                }
                
                # Capture the screenshot
                screenshot = sct.grab(monitor)
                
                # Convert to PIL Image
                img = Image.frombytes("RGB", screenshot.size, screenshot.bgra, "raw", "BGRX")
                
                # Generate filename if not provided
                if save_path is None:
                    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                    save_path = os.path.join(self.screenshots_dir, f"poker_screenshot_{timestamp}.png")
                
                # Save the image
                img.save(save_path)
                
                return save_path
            
        except Exception as e:
            raise Exception(f"Failed to capture screenshot: {str(e)}")
    
    def capture_poker_table(self, save_path: str = None) -> str:
        """
        Capture the poker table using the specified coordinates
        Expanded coordinates: -1481, 50 to -56, 1004 (expanded top area)
        """
        return self.capture_region(-1481, 50, -56, 1004, save_path)
    
    def capture_hole_cards_area(self, save_path: str = None) -> str:
        """
        Capture the full poker table for hole card identification
        Expanded to include more top area where cards might be
        """
        if save_path is None:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            save_path = os.path.join(self.screenshots_dir, f"hole_cards_{timestamp}.png")
        
        return self.capture_region(-1481, 50, -56, 1004, save_path)
    
    def capture_community_cards_area(self, save_path: str = None) -> str:
        """
        Capture just the center area where community cards appear
        This is a smaller, focused area for faster analysis
        """
        if save_path is None:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            save_path = os.path.join(self.screenshots_dir, f"community_cards_{timestamp}.png")
        
        # Calculate center area of the poker table
        # Full table: -1481, 112 to -56, 1004
        # Center area (roughly middle 40% width, 30% height)
        full_width = -56 - (-1481)  # 1425
        full_height = 1004 - 112    # 892
        
        center_x = -1481 + full_width // 2
        center_y = 112 + full_height // 2
        
        # Community cards area (smaller focused region)
        community_width = int(full_width * 0.4)  # 40% of table width
        community_height = int(full_height * 0.3)  # 30% of table height
        
        left = center_x - community_width // 2
        top = center_y - community_height // 2
        right = center_x + community_width // 2
        bottom = center_y + community_height // 2
        
        return self.capture_region(left, top, right, bottom, save_path)
    
    def get_monitor_info(self) -> list:
        """Get information about all available monitors"""
        try:
            with self._get_sct() as sct:
                monitors = []
                for i, monitor in enumerate(sct.monitors):
                    monitors.append({
                        "monitor": i,
                        "left": monitor["left"],
                        "top": monitor["top"], 
                        "width": monitor["width"],
                        "height": monitor["height"]
                    })
                return monitors
        except Exception as e:
            print(f"Error getting monitor info: {e}")
            return []
    
    def test_capture(self) -> str:
        """Test the capture functionality with current settings"""
        try:
            # Get monitor info
            monitors = self.get_monitor_info()
            print("Available monitors:")
            for monitor in monitors:
                print(f"  Monitor {monitor['monitor']}: {monitor}")
            
            # Test with a smaller region first (primary monitor center)
            if monitors and len(monitors) > 1:
                primary_monitor = monitors[1]  # Primary monitor
                center_x = primary_monitor['left'] + primary_monitor['width'] // 2
                center_y = primary_monitor['top'] + primary_monitor['height'] // 2
                
                print(f"Testing capture at center of primary monitor: {center_x}, {center_y}")
                
                # Test a small region first
                test_path = self.capture_region(
                    center_x - 100, center_y - 100,
                    center_x + 100, center_y + 100,
                    os.path.join(self.screenshots_dir, "test_capture.png")
                )
                
                print(f"Small test capture successful: {test_path}")
                
                # Now test the poker table capture
                screenshot_path = self.capture_poker_table()
                print(f"Poker table capture successful: {screenshot_path}")
                
                return screenshot_path
            else:
                raise Exception("No monitors detected")
            
        except Exception as e:
            print(f"Test capture failed: {str(e)}")
            return None 