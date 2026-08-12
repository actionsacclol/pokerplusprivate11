import tkinter as tk
from tkinter import ttk, scrolledtext, messagebox, filedialog, simpledialog
import threading
import time
import os
import json
from datetime import datetime
from PIL import Image
from screenshot_capture import ScreenshotCapture
from gpt_vision_analyzer import GPTVisionAnalyzer
from discord_rpc import DiscordRPC

class PokerBotGUI:
    def __init__(self):
        self.root = tk.Tk()
        self.root.title("Made by @YuhgoSlavia with ❤️ ")  
        self.root.geometry("1150x900")  # Increased height from 750 to 800 to fit all sections
        
        # Set the window icon using favicon.png
        try:
            # Load the favicon image
            favicon_path = "favicon.png"
            if os.path.exists(favicon_path):
                favicon_image = Image.open(favicon_path)
                # Convert to PhotoImage for tkinter
                from PIL import ImageTk
                favicon_photo = ImageTk.PhotoImage(favicon_image)
                self.root.iconphoto(True, favicon_photo)
                # Keep a reference to prevent garbage collection
                self.root.favicon_photo = favicon_photo
        except Exception as e:
            print(f"Could not load favicon: {e}")
        
        # Modern font configuration - reduced sizes
        self.fonts = {
            'title': ('Segoe UI', 24, 'bold'),      # Reduced from 28
            'subtitle': ('Segoe UI', 12),           # Reduced from 14
            'heading': ('Segoe UI', 14, 'bold'),    # Reduced from 16
            'subheading': ('Segoe UI', 11, 'bold'), # Reduced from 12
            'body': ('Segoe UI', 10),               # Reduced from 11
            'small': ('Segoe UI', 9),               # Reduced from 10
            'code': ('Consolas', 9),                # Reduced from 10
            'button_large': ('Segoe UI', 12, 'bold'),  # Reduced from 14
            'button_medium': ('Segoe UI', 10, 'bold'), # Reduced from 12
            'button_small': ('Segoe UI', 9, 'bold')    # Reduced from 10
        }
        
        # Load settings
        self.settings = self.load_settings()
        
        # Initialize components
        self.capture = ScreenshotCapture()
        
        # Initialize Discord RPC
        self.discord_rpc = None
        self.discord_enabled = True  # Can be toggled in settings
        self.init_discord_rpc()
        
        # Check for API key and prompt if missing
        self.gpt_analyzer = None
        self.gpt_available = False
        self.check_and_setup_api_key()
        
        # Round state management
        self.current_round_active = False
        self.saved_hole_cards = None  # Will store "A♠ K♦" format
        self.round_start_time = None
        
        # API cost tracking
        self.session_cost = 0.0
        self.api_calls_count = 0
        
        # Theme system
        self.current_theme = 'dark_blue'  # Default theme changed to dark blue professional
        self.themes = {
            'modern': {
                'bg_primary': '#1a1a1a',      # Main background
                'bg_secondary': '#2d2d2d',    # Secondary background
                'bg_tertiary': '#3d3d3d',     # Tertiary background
                'accent_blue': '#0078d4',     # Primary accent
                'accent_teal': '#16a085',     # Success/positive
                'accent_orange': '#f39c12',   # Warning
                'accent_red': '#e74c3c',      # Error/danger
                'text_primary': '#ffffff',    # Primary text
                'text_secondary': '#cccccc',  # Secondary text
                'text_muted': '#888888',      # Muted text
                'border': '#4a4a4a',          # Borders
                'hover': '#404040',           # Hover states
                'neon_cyan': '#16a085',       # Same as teal for compatibility
                'neon_purple': '#9C27B0',     # Purple accent
                'gradient_start': '#0078d4',  # Blue
                'gradient_end': '#16a085'     # Teal
            },
            'vaporwave': {
                'bg_primary': '#0a0a0f',      # Very dark navy/black
                'bg_secondary': '#1a1a2e',    # Dark purple-navy
                'bg_tertiary': '#16213e',     # Slightly lighter purple-navy
                'accent_blue': '#ff006e',     # Hot pink (primary accent)
                'accent_teal': '#8338ec',     # Purple
                'accent_orange': '#ffbe0b',   # Neon yellow
                'accent_red': '#fb5607',      # Neon orange-red
                'text_primary': '#ffffff',    # Pure white text
                'text_secondary': '#ff69b4',  # Hot pink text
                'text_muted': '#9d4edd',      # Muted purple
                'border': '#ff006e',          # Hot pink borders
                'hover': '#ff1493',           # Deep pink hover
                'neon_cyan': '#00f5ff',       # Neon cyan
                'neon_purple': '#bf00ff',     # Neon purple
                'gradient_start': '#ff006e',  # Hot pink
                'gradient_end': '#8338ec'     # Purple
            },
            'cyberpunk': {
                'bg_primary': '#0d1117',      # GitHub dark
                'bg_secondary': '#161b22',    # Darker gray
                'bg_tertiary': '#21262d',     # Medium gray
                'accent_blue': '#00ff41',     # Matrix green
                'accent_teal': '#00ffff',     # Cyan
                'accent_orange': '#ffff00',   # Electric yellow
                'accent_red': '#ff0040',      # Electric red
                'text_primary': '#00ff41',    # Matrix green text
                'text_secondary': '#00ffff',  # Cyan text
                'text_muted': '#7d8590',      # Muted gray
                'border': '#00ff41',          # Matrix green borders
                'hover': '#00cc33',           # Darker green hover
                'neon_cyan': '#00ffff',       # Cyan
                'neon_purple': '#ff00ff',     # Magenta
                'gradient_start': '#00ff41',  # Matrix green
                'gradient_end': '#00ffff'     # Cyan
            },
            'dark_blue': {
                'bg_primary': '#0f1419',      # Very dark blue
                'bg_secondary': '#1e2328',    # Dark blue-gray
                'bg_tertiary': '#2d3748',     # Medium blue-gray
                'accent_blue': '#3182ce',     # Blue
                'accent_teal': '#319795',     # Teal
                'accent_orange': '#ed8936',   # Orange
                'accent_red': '#e53e3e',      # Red
                'text_primary': '#ffffff',    # White text
                'text_secondary': '#a0aec0',  # Light gray text
                'text_muted': '#718096',      # Muted gray
                'border': '#4a5568',          # Gray borders
                'hover': '#2d3748',           # Hover gray
                'neon_cyan': '#38b2ac',       # Teal cyan
                'neon_purple': '#805ad5',     # Purple
                'gradient_start': '#3182ce',  # Blue
                'gradient_end': '#319795'     # Teal
            }
        }
        
        # Load saved coordinates if available
        self.update_capture_coordinates()
        
        # Initialize colors from current theme
        self.load_theme_colors()
        
        self.setup_ui()
    
    def load_theme_colors(self):
        """Load colors from the current theme"""
        self.colors = self.themes[self.current_theme].copy()
        
        # Configure root background
        self.root.configure(bg=self.colors['bg_primary'])
        
        # Setup styles if they exist
        if hasattr(self, 'setup_styles'):
            self.setup_styles()
    
    def setup_styles(self):
        """Configure ttk styles based on current theme"""
        style = ttk.Style()
        
        # Configure frame styles based on current theme
        style.configure('Modern.TFrame', 
                       background=self.colors['bg_secondary'],
                       relief='flat',
                       borderwidth=2,
                       bordercolor=self.colors['border'])
        
        style.configure('Card.TFrame', 
                       background=self.colors['bg_tertiary'],
                       relief='solid',
                       borderwidth=2,
                       bordercolor=self.colors['accent_blue'])
        
        # Configure label styles based on current theme
        style.configure('Title.TLabel',
                       background=self.colors['bg_primary'],
                       foreground=self.colors['text_secondary'],  # Hot pink title
                       font=self.fonts['title'])
        
        style.configure('Heading.TLabel',
                       background=self.colors['bg_secondary'],
                       foreground=self.colors['text_secondary'],  # Hot pink headings
                       font=self.fonts['heading'])
        
        style.configure('Body.TLabel',
                       background=self.colors['bg_secondary'],
                       foreground=self.colors['text_primary'],    # White body text
                       font=self.fonts['body'])
        
        style.configure('Muted.TLabel',
                       background=self.colors['bg_secondary'],
                       foreground=self.colors['text_muted'],      # Purple muted text
                       font=self.fonts['small'])
        
        # Configure vaporwave button styles
        style.configure('Primary.TButton',
                       background=self.colors['accent_blue'],
                       foreground='white',
                       font=self.fonts['button_medium'],
                       padding=(20, 10),
                       borderwidth=2,
                       relief='solid')
        
        style.configure('Success.TButton',
                       background=self.colors['neon_cyan'],
                       foreground='white',
                       font=self.fonts['button_medium'],
                       padding=(15, 8),
                       borderwidth=2,
                       relief='solid')
        
        style.configure('Warning.TButton',
                       background=self.colors['accent_orange'],
                       foreground='black',  # Black text on yellow
                       font=self.fonts['button_medium'],
                       padding=(15, 8),
                       borderwidth=2,
                       relief='solid')
        
        style.configure('Danger.TButton',
                       background=self.colors['accent_red'],
                       foreground='white',
                       font=self.fonts['button_medium'],
                       padding=(15, 8),
                       borderwidth=2,
                       relief='solid')
        
        # Configure vaporwave entry styles with neon borders
        style.configure('Modern.TEntry',
                       fieldbackground='#000000',      # Black background
                       foreground=self.colors['text_secondary'],  # Hot pink text
                       borderwidth=3,
                       relief='solid',
                       bordercolor=self.colors['accent_blue'],
                       insertcolor=self.colors['text_secondary'],
                       selectbackground=self.colors['accent_blue'],
                       selectforeground='white')
        
        # Configure vaporwave combobox styles
        style.configure('Modern.TCombobox',
                       fieldbackground='#000000',      # Black background
                       foreground=self.colors['text_secondary'],  # Hot pink text
                       borderwidth=3,
                       relief='solid',
                       bordercolor=self.colors['accent_blue'],
                       selectbackground=self.colors['accent_blue'],
                       selectforeground='white',
                       arrowcolor=self.colors['text_secondary'])
        
        # Configure dropdown for combobox
        style.map('Modern.TCombobox',
                 fieldbackground=[('readonly', '#000000')],
                 foreground=[('readonly', self.colors['text_secondary'])])
        
        # Configure vaporwave progressbar styles with gradient effect
        style.configure('Modern.Horizontal.TProgressbar',
                       background=self.colors['accent_blue'],
                       troughcolor=self.colors['bg_tertiary'],
                       borderwidth=2,
                       relief='solid',
                       lightcolor=self.colors['neon_cyan'],
                       darkcolor=self.colors['accent_blue'])
        
        # Configure vaporwave labelframe styles
        style.configure('Modern.TLabelframe',
                       background=self.colors['bg_secondary'],
                       foreground=self.colors['text_secondary'],
                       borderwidth=2,
                       relief='solid',
                       bordercolor=self.colors['accent_blue'])
        
        style.configure('Modern.TLabelframe.Label',
                       background=self.colors['bg_secondary'],
                       foreground=self.colors['text_secondary'],
                       font=self.fonts['subheading'])
        
        # Configure entry styles with theme-appropriate colors
        entry_bg = '#ffffff' if self.current_theme == 'modern' else '#000000'
        entry_fg = '#000000' if self.current_theme == 'modern' else self.colors['text_secondary']
        
        style.configure('Modern.TEntry',
                       fieldbackground=entry_bg,
                       foreground=entry_fg,
                       borderwidth=2 if self.current_theme == 'modern' else 3,
                       relief='solid',
                       bordercolor=self.colors['accent_blue'],
                       insertcolor=entry_fg,
                       selectbackground=self.colors['accent_blue'],
                       selectforeground='white')
        
        # Configure combobox styles with theme-appropriate colors
        style.configure('Modern.TCombobox',
                       fieldbackground=entry_bg,
                       foreground=entry_fg,
                       borderwidth=2 if self.current_theme == 'modern' else 3,
                       relief='solid',
                       bordercolor=self.colors['accent_blue'],
                       selectbackground=self.colors['accent_blue'],
                       selectforeground='white',
                       arrowcolor=entry_fg)
        
        # Configure dropdown for combobox
        style.map('Modern.TCombobox',
                 fieldbackground=[('readonly', entry_bg)],
                 foreground=[('readonly', entry_fg)])
    
    def create_modern_button(self, parent, text, command, style='primary', width=None, state='normal'):
        """Create a themed button with appropriate styling for current theme"""
        color_map = {
            'primary': self.colors['accent_blue'],      # Theme primary color
            'success': self.colors['neon_cyan'],        # Theme success color
            'warning': self.colors['accent_orange'],    # Theme warning color
            'danger': self.colors['accent_red'],        # Theme danger color
            'secondary': self.colors['neon_purple']     # Theme secondary color
        }
        
        font_map = {
            'large': self.fonts['button_large'],
            'medium': self.fonts['button_medium'],
            'small': self.fonts['button_small']
        }
        
        bg_color = color_map.get(style, self.colors['accent_blue'])
        font_size = 'medium'
        
        # Determine font size based on button importance
        if 'START' in text or 'ANALYZE' in text:
            font_size = 'large'
        elif len(text) > 20:
            font_size = 'small'
        
        # Adjust styling based on current theme
        if self.current_theme == 'modern':
            # Modern theme: subtle borders, less glow
            border_width = 1
            highlight_thickness = 1
            relief_style = 'raised'
        elif self.current_theme in ['vaporwave', 'cyberpunk']:
            # Neon themes: bold borders, glow effects
            border_width = 2
            highlight_thickness = 2
            relief_style = 'flat'
        else:
            # Other themes: balanced approach
            border_width = 1
            highlight_thickness = 1
            relief_style = 'solid'
        
        # Adjust text color for warning buttons on bright backgrounds
        text_color = 'white'
        if style == 'warning' and self.current_theme == 'vaporwave':
            text_color = 'black'
        
        button = tk.Button(parent, 
                          text=text,
                          command=command,
                          font=font_map[font_size],
                          bg=bg_color,
                          fg=text_color,
                          relief=relief_style,
                          bd=border_width,
                          highlightthickness=highlight_thickness,
                          highlightcolor=bg_color,
                          highlightbackground=self.colors['bg_tertiary'],
                          pady=8 if font_size == 'large' else 6,
                          padx=15,
                          cursor='hand2',
                          state=state,
                          activebackground=self.lighten_color(bg_color),
                          activeforeground=text_color)
        
        if width:
            button.config(width=width)
        
        # Add theme-appropriate hover effects
        def on_enter(e):
            if button['state'] != 'disabled':
                if self.current_theme in ['vaporwave', 'cyberpunk']:
                    # Neon glow effect for neon themes
                    button.config(bg=self.lighten_color(bg_color), 
                                 highlightthickness=highlight_thickness + 1,
                                 relief='solid')
                else:
                    # Subtle hover for other themes
                    button.config(bg=self.lighten_color(bg_color))
        
        def on_leave(e):
            if button['state'] != 'disabled':
                button.config(bg=bg_color,
                             highlightthickness=highlight_thickness,
                             relief=relief_style)
        
        button.bind("<Enter>", on_enter)
        button.bind("<Leave>", on_leave)
        
        return button
    
    def lighten_color(self, color):
        """Lighten a hex color for hover effects"""
        # Simple color lightening - increase each RGB component
        color = color.lstrip('#')
        rgb = tuple(int(color[i:i+2], 16) for i in (0, 2, 4))
        lightened = tuple(min(255, int(c * 1.2)) for c in rgb)
        return f"#{lightened[0]:02x}{lightened[1]:02x}{lightened[2]:02x}"
        
    def setup_ui(self):
        """Setup the modern user interface"""
        # Main container with reduced padding
        main_container = tk.Frame(self.root, bg=self.colors['bg_primary'])
        main_container.pack(fill=tk.BOTH, expand=True, padx=15, pady=12)  # Reduced from 15
        
        # Header section - more compact
        header_frame = tk.Frame(main_container, bg=self.colors['bg_primary'])
        header_frame.pack(fill=tk.X, pady=(0, 15))  # Reduced from 20
        
        # Title with vaporwave styling
        title_label = tk.Label(header_frame, 
                              text="Poker Analysis Bot", 
                              font=self.fonts['title'],
                              bg=self.colors['bg_primary'], 
                              fg=self.colors['text_secondary'])  # Hot pink title
        title_label.pack()
        
        # Discord link under title
        discord_link = tk.Label(header_frame,
                               text="join discord.gg/freeware",
                               font=self.fonts['subtitle'],
                               bg=self.colors['bg_primary'],
                               fg=self.colors['accent_blue'],
                               cursor='hand2')
        discord_link.pack(pady=(2, 0))
        discord_link.bind("<Button-1>", lambda e: self.open_discord())
        
        # Add hover effect for Discord link
        def on_discord_enter(event):
            discord_link.config(fg=self.lighten_color(self.colors['accent_blue']))
        
        def on_discord_leave(event):
            discord_link.config(fg=self.colors['accent_blue'])
        
        discord_link.bind("<Enter>", on_discord_enter)
        discord_link.bind("<Leave>", on_discord_leave)
        
        # Header bottom row with subtitle and cost tracker
        header_bottom = tk.Frame(header_frame, bg=self.colors['bg_primary'])
        header_bottom.pack(fill=tk.X, pady=(3, 0))
        
        # Subtitle on the left with neon cyan
        subtitle_label = tk.Label(header_bottom, 
                                 text="• Follow @YuhgoSlavia on X •", 
                                 font=self.fonts['subtitle'],
                                 bg=self.colors['bg_primary'], 
                                 fg=self.colors['neon_cyan'],  # Neon cyan subtitle
                                 cursor='hand2')
        subtitle_label.pack(side=tk.LEFT)
        subtitle_label.bind("<Button-1>", lambda e: self.open_x_profile())
        
        # Add hover effects for X profile link
        def on_x_enter(event):
            subtitle_label.config(fg=self.lighten_color(self.colors['neon_cyan']))
        
        def on_x_leave(event):
            subtitle_label.config(fg=self.colors['neon_cyan'])
        
        subtitle_label.bind("<Enter>", on_x_enter)
        subtitle_label.bind("<Leave>", on_x_leave)
        
        # Cost tracker on the right
        cost_frame = tk.Frame(header_bottom, bg=self.colors['bg_primary'])
        cost_frame.pack(side=tk.RIGHT)
        
        # Theme switcher button
        theme_btn = self.create_modern_button(cost_frame,
                                             "🎨 Theme",
                                             self.show_theme_menu,
                                             style='secondary')
        theme_btn.pack(side=tk.RIGHT, padx=(0, 15))
        
        tk.Label(cost_frame,
                text="Session Cost:",
                font=self.fonts['small'],
                bg=self.colors['bg_primary'],
                fg=self.colors['text_muted']).pack(side=tk.LEFT)
        
        self.cost_var = tk.StringVar(value="$0.00")
        cost_label = tk.Label(cost_frame,
                             textvariable=self.cost_var,
                             font=self.fonts['body'],
                             bg=self.colors['bg_primary'],
                             fg=self.colors['neon_cyan'])  # Neon cyan cost
        cost_label.pack(side=tk.LEFT, padx=(5, 0))
        
        # API calls counter
        tk.Label(cost_frame,
                text="•",
                font=self.fonts['small'],
                bg=self.colors['bg_primary'],
                fg=self.colors['text_muted']).pack(side=tk.LEFT, padx=(8, 3))
        
        self.calls_var = tk.StringVar(value="0 calls")
        calls_label = tk.Label(cost_frame,
                              textvariable=self.calls_var,
                              font=self.fonts['small'],
                              bg=self.colors['bg_primary'],
                              fg=self.colors['text_muted'])
        calls_label.pack(side=tk.LEFT)
        
        # Main content area with modern layout
        content_frame = tk.Frame(main_container, bg=self.colors['bg_primary'])
        content_frame.pack(fill=tk.BOTH, expand=True)
        
        # Left panel - Controls (reduced width)
        left_panel = tk.Frame(content_frame, bg=self.colors['bg_secondary'], relief='flat', bd=1)
        left_panel.pack(side=tk.LEFT, fill=tk.BOTH, padx=(0, 12), pady=0)  # Reduced padding
        left_panel.configure(width=500)  # Reduced from 600 for better fit
        
        # Right panel - Results
        right_panel = tk.Frame(content_frame, bg=self.colors['bg_secondary'], relief='flat', bd=1)
        right_panel.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True)
        
        # Setup left panel content
        self.setup_controls_panel(left_panel)
        
        # Setup right panel content
        self.setup_results_panel(right_panel)
    
    def setup_controls_panel(self, parent):
        """Setup the modern controls panel"""
        # Controls header
        controls_header = tk.Frame(parent, bg=self.colors['bg_secondary'])
        controls_header.pack(fill=tk.X, padx=15, pady=(12, 8))  # Further reduced padding
        
        controls_title = tk.Label(controls_header,
                                 text="🎮 Controls",
                                 font=self.fonts['heading'],
                                 bg=self.colors['bg_secondary'],
                                 fg=self.colors['text_primary'])
        controls_title.pack(anchor=tk.W)
        
        # Main action section
        action_section = tk.Frame(parent, bg=self.colors['bg_tertiary'], relief='flat', bd=1)
        action_section.pack(fill=tk.X, padx=15, pady=(0, 8))  # Further reduced padding
        
        # Action section header
        action_header = tk.Frame(action_section, bg=self.colors['bg_tertiary'])
        action_header.pack(fill=tk.X, padx=15, pady=(6, 4))  # Further reduced padding
        
        tk.Label(action_header,
                text="🚀 Quick Actions",
                font=self.fonts['subheading'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_primary']).pack(anchor=tk.W)
        
        # Round management buttons
        round_buttons_frame = tk.Frame(action_section, bg=self.colors['bg_tertiary'])
        round_buttons_frame.pack(fill=tk.X, padx=15, pady=(0, 6))  # Further reduced padding
        
        # New Round button (prominent)
        self.new_round_button = self.create_modern_button(
            round_buttons_frame, 
            "🆕 START NEW ROUND", 
            self.start_new_round,
            style='warning'
        )
        self.new_round_button.pack(side=tk.LEFT, padx=(0, 8))  # Reduced spacing
        
        # End Round button
        self.end_round_button = self.create_modern_button(
            round_buttons_frame,
            "🏁 END ROUND",
            self.end_round,
            style='danger',
            state='disabled'
        )
        self.end_round_button.pack(side=tk.LEFT, padx=(0, 12))  # Reduced spacing
        
        # Round status with modern styling
        status_frame = tk.Frame(round_buttons_frame, bg=self.colors['bg_tertiary'])
        status_frame.pack(side=tk.LEFT, fill=tk.X, expand=True)
        
        tk.Label(status_frame, 
                text="Round Status:", 
                font=self.fonts['small'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_secondary']).pack(anchor=tk.W)
        
        self.round_status_var = tk.StringVar(value="No active round")
        tk.Label(status_frame, 
                textvariable=self.round_status_var,
                font=self.fonts['body'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['accent_orange']).pack(anchor=tk.W)
        
        # Main analyze button (very prominent)
        analyze_frame = tk.Frame(action_section, bg=self.colors['bg_tertiary'])
        analyze_frame.pack(fill=tk.X, padx=15, pady=(0, 6))  # Further reduced padding
        
        self.analyze_button = self.create_modern_button(
            analyze_frame,
            "🎯 ANALYZE CURRENT HAND",
            self.analyze_now,
            style='primary',
            state='disabled'
        )
        self.analyze_button.pack(fill=tk.X)
        
        # Warning message with better styling
        warning_frame = tk.Frame(action_section, bg=self.colors['bg_tertiary'])
        warning_frame.pack(fill=tk.X, padx=15, pady=(0, 8))  # Further reduced padding
        
        warning_label = tk.Label(warning_frame,
                                text="⚠️ Always verify AI identified your cards correctly!",  # Shortened text
                                font=self.fonts['small'],
                                bg=self.colors['bg_tertiary'],
                                fg=self.colors['accent_orange'],
                                wraplength=400)  # Reduced wraplength
        warning_label.pack()
        
        # Combined section for hand strength and configuration
        self.setup_combined_section(parent)
        
        # Secondary actions section (more compact)
        self.setup_secondary_actions(parent)
        
        # New Other section
        self.setup_other_section(parent)
        
        # GPT Setup if needed
        if not self.gpt_available:
            self.setup_gpt_section(parent)
        
        # Status bar
        status_frame = tk.Frame(parent, bg=self.colors['bg_secondary'])
        status_frame.pack(fill=tk.X, side=tk.BOTTOM, padx=15, pady=8)  # Further reduced padding
        
        self.status_var = tk.StringVar(value="Ready - Click 'START NEW ROUND' to begin")
        status_label = tk.Label(status_frame,
                               textvariable=self.status_var,
                               font=self.fonts['small'],
                               bg=self.colors['bg_secondary'],
                               fg=self.colors['text_muted'])
        status_label.pack(anchor=tk.W)
    
    def setup_combined_section(self, parent):
        """Setup combined hand strength and configuration section"""
        combined_section = tk.Frame(parent, bg=self.colors['bg_tertiary'], relief='flat', bd=1)
        combined_section.pack(fill=tk.X, padx=15, pady=(0, 8))  # Further reduced padding
        
        # Section header
        combined_header = tk.Frame(combined_section, bg=self.colors['bg_tertiary'])
        combined_header.pack(fill=tk.X, padx=15, pady=(6, 4))  # Further reduced padding
        
        tk.Label(combined_header,
                text="💪 Hand Strength & Configuration",
                font=self.fonts['subheading'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_primary']).pack(anchor=tk.W)
        
        # Hand strength display (compact)
        strength_frame = tk.Frame(combined_section, bg=self.colors['bg_tertiary'])
        strength_frame.pack(fill=tk.X, padx=15, pady=(0, 6))  # Reduced padding
        
        # Strength display in one row
        strength_row = tk.Frame(strength_frame, bg=self.colors['bg_tertiary'])
        strength_row.pack(fill=tk.X, pady=(0, 4))  # Reduced spacing
        
        tk.Label(strength_row,
                text="Strength:",
                font=self.fonts['body'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_secondary']).pack(side=tk.LEFT)
        
        self.strength_percentage_var = tk.StringVar(value="--")
        strength_value = tk.Label(strength_row,
                                 textvariable=self.strength_percentage_var,
                                 font=self.fonts['heading'],
                                 bg=self.colors['bg_tertiary'],
                                 fg=self.colors['accent_blue'])
        strength_value.pack(side=tk.LEFT, padx=(8, 15))  # Reduced spacing
        
        # Description on same row
        self.strength_description_var = tk.StringVar(value="Start a round to see hand strength")
        tk.Label(strength_row,
                textvariable=self.strength_description_var,
                font=self.fonts['small'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_muted']).pack(side=tk.LEFT)
        
        # Compact progress bar
        self.strength_progress = ttk.Progressbar(strength_frame,
                                               length=400,  # Reduced from 450
                                               mode='determinate',
                                               style='Modern.Horizontal.TProgressbar')
        self.strength_progress.pack(fill=tk.X, pady=(0, 4))  # Reduced padding
        
        # Configuration in same section
        config_frame = tk.Frame(combined_section, bg=self.colors['bg_tertiary'])
        config_frame.pack(fill=tk.X, padx=15, pady=(0, 8))  # Reduced padding
        
        # Playing style and username in two rows
        style_row = tk.Frame(config_frame, bg=self.colors['bg_tertiary'])
        style_row.pack(fill=tk.X, pady=(0, 5))  # Reduced spacing
        
        tk.Label(style_row,
                text="Playing Style:",
                font=self.fonts['body'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_secondary']).pack(side=tk.LEFT)
        
        self.risk_var = tk.StringVar(value=self.settings.get('risk_level', 'balanced'))
        risk_combo = ttk.Combobox(style_row,
                                 textvariable=self.risk_var,
                                 values=["conservative", "balanced", "aggressive"],
                                 state="readonly",
                                 width=11,  # Reduced from 12
                                 style='Modern.TCombobox')
        risk_combo.pack(side=tk.LEFT, padx=(8, 12))  # Reduced spacing
        
        # Risk descriptions
        risk_descriptions = {
            "conservative": "🛡️ Safe & Tight",
            "balanced": "⚖️ Standard Play", 
            "aggressive": "🚀 High Risk/Reward"
        }
        
        self.risk_description_var = tk.StringVar(value=risk_descriptions["balanced"])
        tk.Label(style_row,
                textvariable=self.risk_description_var,
                font=self.fonts['small'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_muted']).pack(side=tk.LEFT)
        
        # Update description when risk level changes
        def update_risk_description(*args):
            selected_risk = self.risk_var.get()
            self.risk_description_var.set(risk_descriptions.get(selected_risk, ""))
        
        self.risk_var.trace('w', update_risk_description)
        
        # Username row
        username_row = tk.Frame(config_frame, bg=self.colors['bg_tertiary'])
        username_row.pack(fill=tk.X)
        
        tk.Label(username_row,
                text="Username:",
                font=self.fonts['body'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_secondary']).pack(side=tk.LEFT)
        
        self.username_var = tk.StringVar(value=self.settings.get('username', 'flippedpro'))
        username_entry = ttk.Entry(username_row,
                                  textvariable=self.username_var,
                                  width=11,  # Reduced from 12
                                  style='Modern.TEntry')
        username_entry.pack(side=tk.LEFT, padx=(8, 8))  # Reduced spacing
        
        update_btn = self.create_modern_button(username_row,
                                              "Update",
                                              self.update_username,
                                              style='secondary')
        update_btn.pack(side=tk.LEFT, padx=(0, 12))  # Reduced spacing
        
        tk.Label(username_row,
                text="🎯 For hole card detection",
                font=self.fonts['small'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_muted']).pack(side=tk.LEFT)
    
    def setup_hand_strength_section(self, parent):
        """Setup the hand strength display section"""
        # This method is now replaced by setup_combined_section
        pass
    
    def setup_configuration_section(self, parent):
        """Setup the configuration section"""
        # This method is now replaced by setup_combined_section
        pass
    
    def setup_secondary_actions(self, parent):
        """Setup secondary action buttons - more compact version"""
        secondary_section = tk.Frame(parent, bg=self.colors['bg_tertiary'], relief='flat', bd=1)
        secondary_section.pack(fill=tk.X, padx=15, pady=(0, 8))  # Further reduced padding
        
        # Section header
        secondary_header = tk.Frame(secondary_section, bg=self.colors['bg_tertiary'])
        secondary_header.pack(fill=tk.X, padx=15, pady=(6, 4))  # Further reduced padding
        
        tk.Label(secondary_header,
                text="🔧 Tools & Utilities",
                font=self.fonts['subheading'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_primary']).pack(anchor=tk.W)
        
        # Compact button layout - 2 columns, 3 rows
        buttons_frame = tk.Frame(secondary_section, bg=self.colors['bg_tertiary'])
        buttons_frame.pack(fill=tk.X, padx=15, pady=(0, 8))  # Further reduced padding
        
        # Row 1
        row1 = tk.Frame(buttons_frame, bg=self.colors['bg_tertiary'])
        row1.pack(fill=tk.X, pady=(0, 5))  # Reduced spacing
        
        self.create_modern_button(row1, "🎯 Setup Coordinates", self.setup_coordinates, 'secondary').pack(side=tk.LEFT, padx=(0, 6))
        self.create_modern_button(row1, "🔑 Update API Key", self.update_api_key, 'secondary').pack(side=tk.LEFT)
        
        # Row 2
        row2 = tk.Frame(buttons_frame, bg=self.colors['bg_tertiary'])
        row2.pack(fill=tk.X, pady=(0, 5))
        
        self.create_modern_button(row2, "🗑️ Clear Log", self.clear_log, 'secondary').pack(side=tk.LEFT, padx=(0, 6))
        self.create_modern_button(row2, "🗂️ Clear Screenshots", self.clear_screenshots, 'secondary').pack(side=tk.LEFT)
        
        # Row 3
        row3 = tk.Frame(buttons_frame, bg=self.colors['bg_tertiary'])
        row3.pack(fill=tk.X)
        
        self.create_modern_button(row3, "📂 Open Screenshots", self.open_screenshots_folder, 'secondary').pack(side=tk.LEFT, padx=(0, 6))
        
        # Discord toggle button with dynamic text
        discord_text = "🎮 Discord: ON" if self.discord_enabled else "🎮 Discord: OFF"
        self.discord_toggle_btn = self.create_modern_button(row3, discord_text, self.toggle_discord_rpc, 'secondary')
        self.discord_toggle_btn.pack(side=tk.LEFT)
    
    def setup_gpt_section(self, parent):
        """Setup GPT configuration section if needed"""
        gpt_section = tk.Frame(parent, bg=self.colors['accent_orange'], relief='flat', bd=1)
        gpt_section.pack(fill=tk.X, padx=20, pady=(0, 20))
        
        gpt_header = tk.Frame(gpt_section, bg=self.colors['accent_orange'])
        gpt_header.pack(fill=tk.X, padx=20, pady=15)
        
        tk.Label(gpt_header,
                text="🚀 Setup Required",
                font=self.fonts['subheading'],
                bg=self.colors['accent_orange'],
                fg='white').pack(anchor=tk.W)
        
        tk.Label(gpt_header,
                text="Configure your OpenAI API key to enable AI analysis",
                font=self.fonts['body'],
                bg=self.colors['accent_orange'],
                fg='white').pack(anchor=tk.W, pady=(5, 10))
        
        self.setup_button = self.create_modern_button(gpt_header,
                                                     "🔑 SETUP CHATGPT API KEY",
                                                     self.setup_gpt,
                                                     style='secondary')
        self.setup_button.pack(anchor=tk.W)
    
    def setup_results_panel(self, parent):
        """Setup the modern results panel"""
        # Results header
        results_header = tk.Frame(parent, bg=self.colors['bg_secondary'])
        results_header.pack(fill=tk.X, padx=20, pady=(20, 15))
        
        tk.Label(results_header,
                text="📊 Analysis Results",
                font=self.fonts['heading'],
                bg=self.colors['bg_secondary'],
                fg=self.colors['text_primary']).pack(anchor=tk.W)
        
        # Recommendation display (prominent vaporwave card)
        recommendation_frame = tk.Frame(parent, bg=self.colors['accent_blue'], relief='solid', bd=3)
        recommendation_frame.pack(fill=tk.X, padx=20, pady=(0, 20))
        
        self.recommendation_var = tk.StringVar(value="🎯 Ready for Analysis")
        recommendation_label = tk.Label(recommendation_frame,
                                       textvariable=self.recommendation_var,
                                       font=self.fonts['button_large'],
                                       bg=self.colors['accent_blue'],
                                       fg='white',
                                       pady=20,
                                       wraplength=450)
        recommendation_label.pack(fill=tk.X)
        
        # Results text area with vaporwave styling
        results_container = tk.Frame(parent, bg=self.colors['bg_secondary'])
        results_container.pack(fill=tk.BOTH, expand=True, padx=20, pady=(0, 20))
        
        # Create custom text widget with vaporwave styling
        self.results_text = scrolledtext.ScrolledText(results_container,
                                                     height=30,
                                                     bg=self.colors['bg_primary'],
                                                     fg=self.colors['text_primary'],
                                                     font=self.fonts['code'],
                                                     wrap=tk.WORD,
                                                     relief='solid',
                                                     bd=2,
                                                     insertbackground=self.colors['text_secondary'],
                                                     selectbackground=self.colors['accent_blue'],
                                                     selectforeground='white')
        self.results_text.pack(fill=tk.BOTH, expand=True)
        
        # Configure text tags for colored output with vaporwave colors
        self.results_text.tag_configure("success", foreground=self.colors['neon_cyan'])
        self.results_text.tag_configure("error", foreground=self.colors['accent_red'])
        self.results_text.tag_configure("info", foreground=self.colors['text_secondary'])  # Hot pink
        self.results_text.tag_configure("warning", foreground=self.colors['accent_orange'])
        self.results_text.tag_configure("gpt", foreground=self.colors['neon_purple'])
        self.results_text.tag_configure("muted", foreground=self.colors['text_muted'])
    
    def analyze_now(self):
        """Main analysis function - uses saved hole cards and captures community cards"""
        if not self.gpt_available:
            self.log_message("❌ ChatGPT API not configured. Click 'SETUP CHATGPT API KEY' first.", "error")
            return
        
        if not self.current_round_active or not self.saved_hole_cards:
            self.log_message("❌ No active round. Click 'START NEW ROUND' first to identify your hole cards.", "error")
            return
        
        self.log_message(f"🎯 Analyzing hand with saved hole cards: {self.saved_hole_cards}", "info")
        self.update_status("📸 Capturing community cards...")
        self.recommendation_var.set("🔄 Analyzing current hand...")
        
        # Run in separate thread to avoid blocking UI
        threading.Thread(target=self._analyze_thread, daemon=True).start()
    
    def _analyze_thread(self):
        """Analysis thread - uses saved hole cards and captures community cards"""
        try:
            start_time = time.time()
            
            # Get selected risk level
            risk_level = self.risk_var.get()
            risk_emoji = {"conservative": "🛡️", "balanced": "⚖️", "aggressive": "🚀"}
            
            # Update Discord status - analyzing
            hand_description = f"with {self.saved_hole_cards}" if self.saved_hole_cards else "Unknown hand"
            self.update_discord_status("analyzing", hand_type=hand_description, risk_level=risk_level)
            
            # Capture only the community card area (faster)
            self.root.after(0, self.log_message, "📸 Taking screenshot of community cards area...", "info")
            screenshot_start = time.time()
            
            # Use community cards area if coordinates are set, otherwise use full table
            community_coords = self.settings.get('coordinates', {}).get('community_cards')
            if community_coords:
                screenshot_path = self.capture.capture_community_cards_area()
            else:
                screenshot_path = self.capture.capture_hole_cards_area()  # Use full table as fallback
            
            screenshot_time = time.time() - screenshot_start
            
            # Analyze community cards with saved hole cards
            self.root.after(0, self.log_message, 
                          f"🧠 Analyzing with saved hole cards ({risk_emoji.get(risk_level, '⚖️')} {risk_level.title()} strategy)...", "info")
            self.root.after(0, self.update_status, f"🧠 ChatGPT analyzing ({risk_level.title()} mode)...")
            
            gpt_start = time.time()
            result = self.gpt_analyzer.analyze_with_saved_hole_cards(
                screenshot_path, self.saved_hole_cards, risk_level
            )
            gpt_time = time.time() - gpt_start
            
            # Update cost tracking if we have token usage info
            if result.get("usage"):
                usage = result["usage"]
                prompt_tokens = usage["prompt_tokens"]
                completion_tokens = usage["completion_tokens"]
                self.root.after(0, self.update_session_cost, prompt_tokens, completion_tokens)
            else:
                # Estimate tokens if not available
                estimated_prompt = self.estimate_tokens(f"Image analysis prompt for {risk_level} strategy")
                estimated_completion = self.estimate_tokens(result.get("full_analysis", ""))
                self.root.after(0, self.update_session_cost, estimated_prompt, estimated_completion)
            
            total_time = time.time() - start_time
            
            # Add timing info to result
            result["timing"] = {
                "screenshot": screenshot_time,
                "gpt_analysis": gpt_time,
                "total": total_time
            }
            
            # Update Discord status back to idle after analysis
            self.update_discord_status("idle")
            
            # Display results
            self.root.after(0, self.display_round_based_results, result, screenshot_path, risk_level)
            
        except Exception as e:
            # Update Discord status back to idle on error
            self.update_discord_status("idle")
            error_msg = f"❌ Analysis failed: {str(e)}"
            self.root.after(0, self.log_message, error_msg, "error")
            self.root.after(0, self.recommendation_var.set, "❌ Analysis Failed - Try Again")
            self.root.after(0, self.update_status, "Ready - Click 'ANALYZE POKER HAND' to try again")
    
    def display_round_based_results(self, result, screenshot_path, risk_level):
        """Display round-based analysis results"""
        try:
            timestamp = datetime.now().strftime("%H:%M:%S")
            risk_emoji = {"conservative": "🛡️", "balanced": "⚖️", "aggressive": "🚀"}
            
            if result.get("success", False):
                # Extract the ACTION from ChatGPT's response for the blue box
                full_analysis = result.get("full_analysis", "")
                action_text = "CHECK"  # Default
                amount_text = ""
                
                # Parse ChatGPT's response to extract ACTION and AMOUNT
                for line in full_analysis.split('\n'):
                    if line.strip().startswith('**ACTION:**'):
                        action_text = line.replace('**ACTION:**', '').strip()
                    elif line.strip().startswith('**AMOUNT:**'):
                        amount_text = line.replace('**AMOUNT:**', '').strip()
                
                # Create the blue box text with risk indicator
                if amount_text:
                    blue_box_text = f"{risk_emoji.get(risk_level, '⚖️')} {action_text} {amount_text}"
                else:
                    blue_box_text = f"{risk_emoji.get(risk_level, '⚖️')} {action_text}"
                
                # Update the prominent blue recommendation box
                self.recommendation_var.set(blue_box_text)
                
                # Show ChatGPT's response
                self.log_message(f"\n🃏 ROUND-BASED {risk_level.upper()} ANALYSIS ({timestamp})", "gpt")
                self.log_message(f"💾 Saved Hole Cards: {self.saved_hole_cards}", "info")
                self.log_message("=" * 50, "info")
                
                # Show the FULL ChatGPT response
                if full_analysis:
                    for line in full_analysis.split('\n'):
                        if line.strip():
                            # Highlight the key parts
                            if line.startswith('**MY HOLE CARDS:**'):
                                self.log_message(f"🃏 {line.strip()}", "warning")
                            elif line.startswith('**COMMUNITY CARDS:**'):
                                self.log_message(f"🎯 {line.strip()}", "warning")
                            elif line.startswith('**ACTION:**'):
                                self.log_message(f"🎯 {line.strip()}", "gpt")
                            elif line.startswith('**AMOUNT:**'):
                                self.log_message(f"💰 {line.strip()}", "success")
                            elif line.startswith('**REASON:**'):
                                self.log_message(f"💡 {line.strip()}", "info")
                            else:
                                self.log_message(f"   {line.strip()}", "info")
                
                self.log_message("=" * 50, "info")
                
                # Show timing information
                timing = result.get("timing", {})
                if timing:
                    total_time = timing.get("total", 0)
                    self.log_message(f"⚡ Round-based analysis completed in {total_time:.1f}s", "success")
                    self.log_message("", "info")  # Empty line
                
                self.update_status("✅ Ready for next analysis")
                
            else:
                error = result.get("error", "Unknown error")
                self.log_message(f"❌ Error: {error}", "error")
                self.recommendation_var.set("❌ Analysis Failed")
                self.update_status("Ready - Try again")
                
        except Exception as e:
            self.log_message(f"❌ Display error: {str(e)}", "error")
    
    def display_gpt_results(self, result, screenshot_path, risk_level):
        """Display GPT analysis results from file analysis"""
        try:
            timestamp = datetime.now().strftime("%H:%M:%S")
            risk_emoji = {"conservative": "🛡️", "balanced": "⚖️", "aggressive": "🚀"}
            
            if result.get("success", False):
                # Extract the ACTION from ChatGPT's response for the blue box
                full_analysis = result.get("full_analysis", "")
                action_text = "CHECK"  # Default
                amount_text = ""
                
                # Parse ChatGPT's response to extract ACTION and AMOUNT
                for line in full_analysis.split('\n'):
                    if line.strip().startswith('**ACTION:**'):
                        action_text = line.replace('**ACTION:**', '').strip()
                    elif line.strip().startswith('**AMOUNT:**'):
                        amount_text = line.replace('**AMOUNT:**', '').strip()
                
                # Create the blue box text with risk indicator
                if amount_text:
                    blue_box_text = f"{risk_emoji.get(risk_level, '⚖️')} {action_text} {amount_text}"
                else:
                    blue_box_text = f"{risk_emoji.get(risk_level, '⚖️')} {action_text}"
                
                # Update the prominent blue recommendation box
                self.recommendation_var.set(blue_box_text)
                
                # Show ChatGPT's response
                self.log_message(f"\n📁 FILE {risk_level.upper()} ANALYSIS ({timestamp})", "gpt")
                self.log_message(f"📸 File: {screenshot_path}", "info")
                self.log_message("=" * 50, "info")
                
                # Show the FULL ChatGPT response
                if full_analysis:
                    for line in full_analysis.split('\n'):
                        if line.strip():
                            # Highlight the key parts
                            if line.startswith('**MY HOLE CARDS:**') or line.startswith('**HOLE CARDS:**'):
                                self.log_message(f"🃏 {line.strip()}", "warning")
                            elif line.startswith('**COMMUNITY CARDS:**'):
                                self.log_message(f"🎯 {line.strip()}", "warning")
                            elif line.startswith('**ACTION:**'):
                                self.log_message(f"🎯 {line.strip()}", "gpt")
                            elif line.startswith('**AMOUNT:**'):
                                self.log_message(f"💰 {line.strip()}", "success")
                            elif line.startswith('**REASON:**'):
                                self.log_message(f"💡 {line.strip()}", "info")
                            else:
                                self.log_message(f"   {line.strip()}", "info")
                
                self.log_message("=" * 50, "info")
                self.log_message(f"⚡ File analysis completed", "success")
                self.log_message("", "info")  # Empty line
                
                self.update_status("✅ Ready for next analysis")
                
            else:
                error = result.get("error", "Unknown error")
                self.log_message(f"❌ Error: {error}", "error")
                self.recommendation_var.set("❌ Analysis Failed")
                self.update_status("Ready - Try again")
                
        except Exception as e:
            self.log_message(f"❌ Display error: {str(e)}", "error")
    
    def setup_gpt(self):
        """Setup GPT-4 Vision API key"""
        api_key = simpledialog.askstring(
            "OpenAI API Key", 
            "Enter your OpenAI API key for ChatGPT-4 Vision:\n\n" +
            "Get your API key at: https://platform.openai.com/api-keys\n" +
            "Make sure you have GPT-4 Vision access enabled.",
            show='*'
        )
        
        if api_key:
            try:
                self.log_message("🔑 Testing API key...", "info")
                
                # Test the API key
                test_analyzer = GPTVisionAnalyzer(api_key=api_key)
                
                # Save to environment variable for this session
                os.environ['OPENAI_API_KEY'] = api_key
                
                # Update the analyzer
                self.gpt_analyzer = test_analyzer
                self.gpt_available = True
                
                self.log_message("✅ ChatGPT-4 Vision API key configured successfully!", "success")
                
                # Remove setup button and update UI
                if hasattr(self, 'setup_button'):
                    self.setup_button.destroy()
                
                self.recommendation_var.set("✅ ChatGPT Ready! Click 'ANALYZE POKER HAND' to start")
                
            except Exception as e:
                self.log_message(f"❌ Invalid API key: {str(e)}", "error")
                self.log_message("💡 Make sure you have GPT-4 Vision access and a valid API key", "warning")
    
    def analyze_file(self):
        """Analyze a selected image file"""
        if not self.gpt_available:
            self.log_message("❌ ChatGPT API not configured. Setup API key first.", "error")
            return
            
        try:
            file_path = filedialog.askopenfilename(
                title="Select poker screenshot",
                filetypes=[("Image files", "*.png *.jpg *.jpeg *.bmp *.gif")]
            )
            
            if file_path:
                risk_level = self.risk_var.get()
                risk_emoji = {"conservative": "🛡️", "balanced": "⚖️", "aggressive": "🚀"}
                
                self.log_message(f"📁 Analyzing file: {file_path}", "info")
                self.update_status(f"🧠 ChatGPT analyzing image ({risk_level.title()} mode)...")
                self.recommendation_var.set("🔄 Analyzing selected image...")
                
                def analyze_thread():
                    try:
                        result = self.gpt_analyzer.analyze_poker_screenshot(file_path, risk_level)
                        
                        # Update cost tracking for file analysis
                        if result.get("usage"):
                            usage = result["usage"]
                            prompt_tokens = usage["prompt_tokens"]
                            completion_tokens = usage["completion_tokens"]
                            self.root.after(0, self.update_session_cost, prompt_tokens, completion_tokens)
                        else:
                            # Estimate tokens for file analysis
                            estimated_prompt = self.estimate_tokens(f"File analysis for {risk_level} strategy")
                            estimated_completion = self.estimate_tokens(result.get("full_analysis", ""))
                            self.root.after(0, self.update_session_cost, estimated_prompt, estimated_completion)
                        
                        self.root.after(0, self.display_gpt_results, result, file_path, risk_level)
                    except Exception as e:
                        self.root.after(0, self.log_message, 
                                      f"❌ File analysis failed: {str(e)}", "error")
                        self.root.after(0, self.update_status, "Ready")
                
                threading.Thread(target=analyze_thread, daemon=True).start()
                
        except Exception as e:
            self.log_message(f"❌ File selection failed: {str(e)}", "error")
    
    def clear_log(self):
        """Clear the results log"""
        self.results_text.delete(1.0, tk.END)
        self.recommendation_var.set("Log cleared - Ready for analysis")
        self.log_message("🧹 Log cleared", "info")
    
    def clear_screenshots(self):
        """Clear all files in the screenshots folder"""
        try:
            import glob
            
            # Ask for confirmation
            result = messagebox.askyesno(
                "Clear Screenshots", 
                "Are you sure you want to delete ALL files in the screenshots folder?\n\n" +
                "This action cannot be undone.",
                icon='warning'
            )
            
            if not result:
                return
            
            # Get screenshots folder path
            screenshots_folder = "screenshots"
            if not os.path.exists(screenshots_folder):
                self.log_message("📁 Screenshots folder doesn't exist", "info")
                return
            
            # Find all files in screenshots folder
            file_patterns = [
                os.path.join(screenshots_folder, "*.png"),
                os.path.join(screenshots_folder, "*.jpg"),
                os.path.join(screenshots_folder, "*.jpeg"),
                os.path.join(screenshots_folder, "*.bmp"),
                os.path.join(screenshots_folder, "*.gif")
            ]
            
            deleted_count = 0
            for pattern in file_patterns:
                files = glob.glob(pattern)
                for file_path in files:
                    try:
                        os.remove(file_path)
                        deleted_count += 1
                    except Exception as e:
                        self.log_message(f"❌ Failed to delete {file_path}: {str(e)}", "error")
            
            if deleted_count > 0:
                self.log_message(f"🗂️ Deleted {deleted_count} screenshot file(s)", "success")
            else:
                self.log_message("📁 No screenshot files found to delete", "info")
                
        except Exception as e:
            self.log_message(f"❌ Failed to clear screenshots: {str(e)}", "error")
    
    def open_screenshots_folder(self):
        """Open the screenshots folder for debugging purposes"""
        try:
            screenshots_folder = "screenshots"
            if os.path.exists(screenshots_folder):
                os.startfile(screenshots_folder)
            else:
                self.log_message("📁 Screenshots folder doesn't exist", "info")
        except Exception as e:
            self.log_message(f"❌ Failed to open screenshots folder: {str(e)}", "error")
    
    def setup_coordinates(self):
        """Help user setup correct screen capture coordinates with monitor screenshots"""
        try:
            # Show coordinate setup options
            setup_dialog = tk.Toplevel(self.root)
            setup_dialog.title("🎯 Coordinate Setup")
            setup_dialog.geometry("500x400")
            setup_dialog.configure(bg='#2b2b2b')
            setup_dialog.transient(self.root)
            setup_dialog.grab_set()
            
            # Center the dialog
            setup_dialog.geometry("+{}+{}".format(
                self.root.winfo_rootx() + 50,
                self.root.winfo_rooty() + 50
            ))
            
            # Title
            title_label = tk.Label(setup_dialog, text="🎯 Screen Coordinate Setup", 
                                  font=('Arial', 16, 'bold'), 
                                  bg='#2b2b2b', fg='#ffffff')
            title_label.pack(pady=20)
            
            # Instructions
            instructions = tk.Label(setup_dialog, 
                                   text="Take screenshots of all monitors and select areas within the images.\n" +
                                        "This is safer than fullscreen overlays.",
                                   font=('Arial', 10), 
                                   bg='#2b2b2b', fg='#cccccc',
                                   wraplength=450)
            instructions.pack(pady=10)
            
            # Current coordinates display
            current_frame = ttk.LabelFrame(setup_dialog, text="Current Coordinates", padding=10)
            current_frame.pack(fill=tk.X, padx=20, pady=10)
            
            current_text = tk.Text(current_frame, height=4, width=50, font=('Consolas', 9))
            current_text.pack()
            
            # Load current coordinates
            hole_coords = self.settings.get('coordinates', {}).get('hole_cards', {})
            community_coords = self.settings.get('coordinates', {}).get('community_cards', {})
            
            coords_text = f"Hole Cards Area:\n"
            if hole_coords:
                coords_text += f"  Left: {hole_coords.get('left', 'N/A')}, Top: {hole_coords.get('top', 'N/A')}, Right: {hole_coords.get('right', 'N/A')}, Bottom: {hole_coords.get('bottom', 'N/A')}\n\n"
            else:
                coords_text += f"  Not set\n\n"
            
            coords_text += f"Community Cards Area:\n"
            if community_coords:
                coords_text += f"  Left: {community_coords.get('left', 'N/A')}, Top: {community_coords.get('top', 'N/A')}, Right: {community_coords.get('right', 'N/A')}, Bottom: {community_coords.get('bottom', 'N/A')}"
            else:
                coords_text += f"  Not set"
            
            current_text.insert(tk.END, coords_text)
            current_text.config(state=tk.DISABLED)
            
            # Buttons frame
            button_frame = ttk.Frame(setup_dialog)
            button_frame.pack(fill=tk.X, padx=20, pady=20)
            
            # Setup buttons
            hole_cards_btn = tk.Button(button_frame, text="🃏 Setup Hole Cards Area", 
                                      command=lambda: self.start_monitor_selection("hole_cards", setup_dialog),
                                      font=('Arial', 11, 'bold'),
                                      bg='#4CAF50', fg='white',
                                      relief=tk.RAISED, bd=2, pady=8)
            hole_cards_btn.pack(fill=tk.X, pady=(0, 10))
            
            community_cards_btn = tk.Button(button_frame, text="🎯 Setup Community Cards Area", 
                                           command=lambda: self.start_monitor_selection("community_cards", setup_dialog),
                                           font=('Arial', 11, 'bold'),
                                           bg='#2196F3', fg='white',
                                           relief=tk.RAISED, bd=2, pady=8)
            community_cards_btn.pack(fill=tk.X, pady=(0, 10))
            
            # Test buttons
            test_frame = ttk.Frame(button_frame)
            test_frame.pack(fill=tk.X, pady=(10, 0))
            
            test_hole_btn = tk.Button(test_frame, text="📸 Test Hole Cards", 
                                     command=lambda: self.test_coordinate_area("hole_cards"),
                                     font=('Arial', 9),
                                     bg='#FF9800', fg='white')
            test_hole_btn.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(0, 5))
            
            test_community_btn = tk.Button(test_frame, text="📸 Test Community Cards", 
                                          command=lambda: self.test_coordinate_area("community_cards"),
                                          font=('Arial', 9),
                                          bg='#FF9800', fg='white')
            test_community_btn.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(5, 0))
            
            # Close button
            close_btn = tk.Button(button_frame, text="✅ Done", 
                                 command=setup_dialog.destroy,
                                 font=('Arial', 10),
                                 bg='#666666', fg='white')
            close_btn.pack(fill=tk.X, pady=(15, 0))
            
        except Exception as e:
            self.log_message(f"❌ Coordinate setup failed: {str(e)}", "error")
    
    def start_monitor_selection(self, area_type, parent_dialog):
        """Start the monitor screenshot selection process"""
        try:
            parent_dialog.withdraw()  # Hide the setup dialog
            
            # Take screenshots of all monitors
            self.log_message("📸 Taking screenshots of all monitors...", "info")
            monitor_screenshots = self.capture_all_monitors()
            
            if not monitor_screenshots:
                self.log_message("❌ Failed to capture monitor screenshots", "error")
                parent_dialog.deiconify()
                return
            
            # Create selection window with monitor screenshots
            self.create_monitor_selection_window(area_type, parent_dialog, monitor_screenshots)
            
        except Exception as e:
            self.log_message(f"❌ Monitor selection failed: {str(e)}", "error")
            parent_dialog.deiconify()
    
    def capture_all_monitors(self):
        """Capture screenshots of all available monitors"""
        try:
            import mss
            monitor_screenshots = []
            
            with mss.mss() as sct:
                # Get all monitors (skip index 0 which is all monitors combined)
                for i, monitor in enumerate(sct.monitors[1:], 1):
                    try:
                        # Capture this monitor
                        screenshot = sct.grab(monitor)
                        
                        # Convert to PIL Image
                        img = Image.frombytes("RGB", screenshot.size, screenshot.bgra, "raw", "BGRX")
                        
                        # Save screenshot
                        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                        screenshot_path = os.path.join(self.capture.screenshots_dir, f"monitor_{i}_{timestamp}.png")
                        img.save(screenshot_path)
                        
                        monitor_screenshots.append({
                            'monitor_id': i,
                            'path': screenshot_path,
                            'bounds': monitor,
                            'image': img
                        })
                        
                        self.log_message(f"✅ Captured Monitor {i}: {monitor['width']}x{monitor['height']}", "success")
                        
                    except Exception as e:
                        self.log_message(f"❌ Failed to capture Monitor {i}: {str(e)}", "error")
            
            return monitor_screenshots
            
        except Exception as e:
            self.log_message(f"❌ Failed to capture monitors: {str(e)}", "error")
            return []
    
    def create_monitor_selection_window(self, area_type, parent_dialog, monitor_screenshots):
        """Create a window showing all monitor screenshots for area selection"""
        try:
            # Create selection window
            selection_window = tk.Toplevel(self.root)
            area_name = "Hole Cards (Full Table)" if area_type == "hole_cards" else "Community Cards"
            selection_window.title(f"🎯 Select {area_name} Area")
            selection_window.geometry("1000x700")
            selection_window.configure(bg='#2b2b2b')
            
            # Make window modal and bring to front
            selection_window.transient(self.root)
            selection_window.grab_set()
            selection_window.lift()
            selection_window.focus_force()
            selection_window.attributes('-topmost', True)
            
            # Center the window
            selection_window.update_idletasks()
            x = (selection_window.winfo_screenwidth() // 2) - (1000 // 2)
            y = (selection_window.winfo_screenheight() // 2) - (700 // 2)
            selection_window.geometry(f"1000x700+{x}+{y}")
            
            # Variables for selection
            self.current_selection = {
                'area_type': area_type,
                'parent_dialog': parent_dialog,
                'selection_window': selection_window,
                'start_x': None,
                'start_y': None,
                'rect_id': None,
                'monitor_offset_x': 0,
                'monitor_offset_y': 0,
                'current_monitor': None
            }
            
            # Title and instructions
            title_frame = ttk.Frame(selection_window)
            title_frame.pack(fill=tk.X, padx=10, pady=10)
            
            title_label = tk.Label(title_frame, text=f"🎯 Select {area_name} Area", 
                                  font=('Arial', 16, 'bold'), 
                                  bg='#2b2b2b', fg='#ffffff')
            title_label.pack()
            
            instructions = tk.Label(title_frame, 
                                   text="Click and drag on the monitor screenshot to select the area.\n" +
                                        "The coordinates will be automatically calculated for screen capture.",
                                   font=('Arial', 10), 
                                   bg='#2b2b2b', fg='#cccccc')
            instructions.pack(pady=(5, 0))
            
            # Check if we have monitor screenshots
            if not monitor_screenshots:
                error_label = tk.Label(selection_window, 
                                     text="❌ No monitor screenshots available.\nPlease try again.",
                                     font=('Arial', 14, 'bold'),
                                     bg='#2b2b2b', fg='#ff4444')
                error_label.pack(expand=True)
                
                # Add close button
                close_btn = tk.Button(selection_window, text="❌ Close", 
                                     command=lambda: self.close_selection_window(selection_window, parent_dialog),
                                     font=('Arial', 12, 'bold'),
                                     bg='#f44336', fg='white')
                close_btn.pack(pady=20)
                return
            
            # Create scrollable frame for monitors
            canvas_frame = ttk.Frame(selection_window)
            canvas_frame.pack(fill=tk.BOTH, expand=True, padx=10, pady=10)
            
            canvas = tk.Canvas(canvas_frame, bg='#2b2b2b')
            scrollbar = ttk.Scrollbar(canvas_frame, orient="vertical", command=canvas.yview)
            scrollable_frame = ttk.Frame(canvas)
            
            scrollable_frame.bind(
                "<Configure>",
                lambda e: canvas.configure(scrollregion=canvas.bbox("all"))
            )
            
            canvas.create_window((0, 0), window=scrollable_frame, anchor="nw")
            canvas.configure(yscrollcommand=scrollbar.set)
            
            canvas.pack(side="left", fill="both", expand=True)
            scrollbar.pack(side="right", fill="y")
            
            # Add monitor screenshots
            for monitor_data in monitor_screenshots:
                self.add_monitor_to_selection(scrollable_frame, monitor_data)
            
            # Buttons
            button_frame = ttk.Frame(selection_window)
            button_frame.pack(fill=tk.X, padx=10, pady=10)
            
            cancel_btn = tk.Button(button_frame, text="❌ Cancel", 
                                  command=lambda: self.close_selection_window(selection_window, parent_dialog),
                                  font=('Arial', 12, 'bold'),
                                  bg='#f44336', fg='white')
            cancel_btn.pack(side=tk.RIGHT, padx=(10, 0))
            
            # Ensure window cleanup on close
            selection_window.protocol("WM_DELETE_WINDOW", 
                                    lambda: self.close_selection_window(selection_window, parent_dialog))
            
        except Exception as e:
            self.log_message(f"❌ Failed to create selection window: {str(e)}", "error")
            if parent_dialog and parent_dialog.winfo_exists():
                parent_dialog.deiconify()
    
    def close_selection_window(self, selection_window, parent_dialog):
        """Properly close the selection window and restore parent dialog"""
        try:
            if selection_window and selection_window.winfo_exists():
                selection_window.grab_release()
                selection_window.destroy()
            if parent_dialog and parent_dialog.winfo_exists():
                parent_dialog.deiconify()
                parent_dialog.lift()
                parent_dialog.focus_force()
            self.log_message("❌ Coordinate selection cancelled", "warning")
        except Exception as e:
            self.log_message(f"❌ Error closing selection window: {str(e)}", "error")
    
    def add_monitor_to_selection(self, parent_frame, monitor_data):
        """Add a monitor screenshot to the selection window"""
        try:
            from PIL import ImageTk
            
            # Monitor frame
            monitor_frame = ttk.LabelFrame(parent_frame, text=f"Monitor {monitor_data['monitor_id']}", padding=10)
            monitor_frame.pack(fill=tk.X, pady=10)
            
            # Resize image for display (max 800px wide)
            img = monitor_data['image']
            display_width = min(800, img.width)
            display_height = int(img.height * (display_width / img.width))
            
            # Calculate scale factor for coordinate conversion
            scale_x = img.width / display_width
            scale_y = img.height / display_height
            
            # Resize image
            display_img = img.resize((display_width, display_height), Image.Resampling.LANCZOS)
            
            # Convert to PhotoImage using PIL ImageTk
            photo = ImageTk.PhotoImage(display_img)
            
            # Create canvas for image and selection
            canvas = tk.Canvas(monitor_frame, width=display_width, height=display_height, 
                             bg='white', relief=tk.SUNKEN, bd=2)
            canvas.pack()
            
            # Display image
            canvas.create_image(0, 0, anchor=tk.NW, image=photo)
            canvas.image = photo  # Keep a reference
            
            # Store monitor info for coordinate calculation
            canvas.monitor_data = monitor_data
            canvas.scale_x = scale_x
            canvas.scale_y = scale_y
            
            # Bind mouse events for selection
            canvas.bind('<Button-1>', lambda e: self.start_area_selection(e, canvas))
            canvas.bind('<B1-Motion>', lambda e: self.update_area_selection(e, canvas))
            canvas.bind('<ButtonRelease-1>', lambda e: self.finish_area_selection(e, canvas))
            
        except Exception as e:
            self.log_message(f"❌ Failed to add monitor {monitor_data['monitor_id']}: {str(e)}", "error")
    
    def start_area_selection(self, event, canvas):
        """Start area selection on a monitor canvas"""
        self.current_selection['start_x'] = event.x
        self.current_selection['start_y'] = event.y
        self.current_selection['current_canvas'] = canvas
        
        # Clear any existing rectangle
        if self.current_selection['rect_id']:
            canvas.delete(self.current_selection['rect_id'])
    
    def update_area_selection(self, event, canvas):
        """Update area selection rectangle"""
        if (self.current_selection['start_x'] is not None and 
            self.current_selection['start_y'] is not None and
            canvas == self.current_selection['current_canvas']):
            
            # Clear previous rectangle
            if self.current_selection['rect_id']:
                canvas.delete(self.current_selection['rect_id'])
            
            # Draw new rectangle
            self.current_selection['rect_id'] = canvas.create_rectangle(
                self.current_selection['start_x'], self.current_selection['start_y'],
                event.x, event.y,
                outline='red', width=3, fill='red', stipple='gray25'
            )
    
    def finish_area_selection(self, event, canvas):
        """Finish area selection and save coordinates"""
        if (self.current_selection['start_x'] is not None and 
            self.current_selection['start_y'] is not None and
            canvas == self.current_selection['current_canvas']):
            
            # Calculate selection bounds on the display image
            x1 = min(self.current_selection['start_x'], event.x)
            y1 = min(self.current_selection['start_y'], event.y)
            x2 = max(self.current_selection['start_x'], event.x)
            y2 = max(self.current_selection['start_y'], event.y)
            
            # Convert to actual screen coordinates
            monitor_bounds = canvas.monitor_data['bounds']
            actual_x1 = int(x1 * canvas.scale_x) + monitor_bounds['left']
            actual_y1 = int(y1 * canvas.scale_y) + monitor_bounds['top']
            actual_x2 = int(x2 * canvas.scale_x) + monitor_bounds['left']
            actual_y2 = int(y2 * canvas.scale_y) + monitor_bounds['top']
            
            # Validate selection size
            if (actual_x2 - actual_x1) < 50 or (actual_y2 - actual_y1) < 50:
                messagebox.showwarning("Selection Too Small", 
                                     "Please select a larger area (at least 50x50 pixels)")
                return
            
            # Save coordinates
            area_type = self.current_selection['area_type']
            area_name = "Hole Cards" if area_type == "hole_cards" else "Community Cards"
            
            self.save_coordinates(area_type, actual_x1, actual_y1, actual_x2, actual_y2)
            
            # Close windows and show success
            self.close_selection_window(self.current_selection['selection_window'], 
                                      self.current_selection['parent_dialog'])
            
            self.log_message(f"✅ {area_name} coordinates saved: ({actual_x1}, {actual_y1}) to ({actual_x2}, {actual_y2})", "success")
            self.log_message(f"📏 Size: {actual_x2 - actual_x1}x{actual_y2 - actual_y1} pixels", "info")
    
    def test_coordinate_area(self, area_type):
        """Test the coordinates for a specific area"""
        try:
            area_name = "Hole Cards" if area_type == "hole_cards" else "Community Cards"
            self.log_message(f"📸 Testing {area_name} coordinates...", "info")
            
            if area_type == "hole_cards":
                screenshot_path = self.capture.capture_hole_cards_area()
            else:
                screenshot_path = self.capture.capture_community_cards_area()
            
            self.log_message(f"✅ {area_name} test screenshot saved: {screenshot_path}", "success")
            
            # Try to open the screenshot
            try:
                os.startfile(screenshot_path)
            except:
                pass
                
        except Exception as e:
            self.log_message(f"❌ {area_name} test failed: {str(e)}", "error")
    
    def log_message(self, message, tag=""):
        """Add a message to the results log"""
        try:
            self.results_text.insert(tk.END, message + "\n", tag)
            self.results_text.see(tk.END)
            self.root.update_idletasks()
        except Exception as e:
            print(f"Error logging message: {e}")
    
    def update_status(self, status):
        """Update the status message"""
        try:
            self.status_var.set(status)
            self.root.update_idletasks()
        except Exception as e:
            print(f"Error updating status: {e}")
    
    def start_new_round(self):
        """Start a new round by capturing and identifying hole cards"""
        if not self.gpt_available:
            self.log_message("❌ ChatGPT API not configured. Setup API key first.", "error")
            return
        
        self.log_message("🆕 Starting new poker round...", "info")
        self.update_status("📸 Capturing hole cards...")
        self.recommendation_var.set("🔄 Identifying your hole cards...")
        self.new_round_button.config(state='disabled')
        
        # Run in separate thread to avoid blocking UI
        threading.Thread(target=self._start_new_round_thread, daemon=True).start()
    
    def _start_new_round_thread(self):
        """New round thread - captures and analyzes hole cards"""
        try:
            start_time = time.time()
            
            # Update Discord status - starting round
            self.update_discord_status("custom", details="Starting new round", state="Identifying hole cards")
            
            # Capture full poker table for hole card identification
            self.root.after(0, self.log_message, "📸 Taking screenshot for hole card identification...", "info")
            screenshot_path = self.capture.capture_hole_cards_area()
            
            # Analyze hole cards only
            self.root.after(0, self.log_message, "🃏 Identifying your hole cards...", "info")
            username = self.settings.get('username', 'flippedpro')
            self.root.after(0, self.log_message, f"🎯 Looking for username: '{username}'", "info")
            result = self.gpt_analyzer.analyze_hole_cards_only(screenshot_path, username)
            
            # Update cost tracking for hole card identification
            if result.get("usage"):
                usage = result["usage"]
                prompt_tokens = usage["prompt_tokens"]
                completion_tokens = usage["completion_tokens"]
                self.root.after(0, self.update_session_cost, prompt_tokens, completion_tokens)
            else:
                # Estimate tokens for hole card identification
                estimated_prompt = self.estimate_tokens(f"Hole card identification for username {username}")
                estimated_completion = self.estimate_tokens(result.get("hole_cards", ""))
                self.root.after(0, self.update_session_cost, estimated_prompt, estimated_completion)
            
            total_time = time.time() - start_time
            
            if result.get("success", False):
                hole_cards = result.get("hole_cards", "UNKNOWN")
                
                # Check if hole cards were actually identified
                if "NO CLEAR HOLE CARDS VISIBLE" in hole_cards or "unable to identify" in hole_cards.lower():
                    # Failed to identify hole cards
                    self.update_discord_status("idle")  # Reset Discord status
                    self.root.after(0, self.log_message, f"❌ Could not identify hole cards: {hole_cards}", "error")
                    self.root.after(0, self.log_message, f"📸 Screenshot saved: {screenshot_path}", "info")
                    self.root.after(0, self.log_message, "💡 Try adjusting the poker table position or lighting", "warning")
                    self.root.after(0, self.recommendation_var.set, "❌ Could not identify hole cards")
                    self.root.after(0, self.update_status, "Ready - Try starting round again")
                    self.root.after(0, lambda: self.new_round_button.config(state='normal'))
                    return
                
                # Save hole cards for this round
                self.saved_hole_cards = hole_cards
                self.current_round_active = True
                self.round_start_time = time.time()
                
                # Update Discord status - active round
                self.update_discord_status("round", hole_cards=hole_cards, action="Round active")
                
                # Update UI
                self.root.after(0, self.update_round_status, hole_cards)
                self.root.after(0, self.log_message, f"🃏 Hole cards identified: {hole_cards}", "success")
                self.root.after(0, self.log_message, f"⚡ Round setup completed in {total_time:.1f}s", "success")
                self.root.after(0, self.recommendation_var.set, f"🃏 Round Active: {hole_cards}")
                self.root.after(0, self.update_status, "✅ Round active - Ready to analyze hands")
                
                # Calculate and display hand strength
                self.root.after(0, self.calculate_and_display_hand_strength, hole_cards)
                
                # Enable analyze button, keep new round button disabled
                self.root.after(0, lambda: self.analyze_button.config(state='normal'))
                self.root.after(0, lambda: self.end_round_button.config(state='normal'))
                
            else:
                error = result.get("error", "Unknown error")
                self.update_discord_status("idle")  # Reset Discord status on error
                self.root.after(0, self.log_message, f"❌ Failed to identify hole cards: {error}", "error")
                self.root.after(0, self.recommendation_var.set, "❌ Failed to identify hole cards")
                self.root.after(0, self.update_status, "Ready - Try starting round again")
                self.root.after(0, lambda: self.new_round_button.config(state='normal'))
                
        except Exception as e:
            self.update_discord_status("idle")  # Reset Discord status on error
            error_msg = f"❌ New round failed: {str(e)}"
            self.root.after(0, self.log_message, error_msg, "error")
            self.root.after(0, self.recommendation_var.set, "❌ Round Start Failed")
            self.root.after(0, self.update_status, "Ready - Try again")
            self.root.after(0, lambda: self.new_round_button.config(state='normal'))
    
    def update_round_status(self, hole_cards):
        """Update the round status display"""
        if self.current_round_active:
            self.round_status_var.set(f"Active: {hole_cards}")
        else:
            self.round_status_var.set("No active round - Click 'START NEW ROUND'")
    
    def end_round(self):
        """End the current round"""
        self.current_round_active = False
        self.saved_hole_cards = None
        self.round_start_time = None
        
        # Update Discord status back to idle
        self.update_discord_status("idle")
        
        # Update UI
        self.update_round_status(None)
        self.log_message("🏁 Round ended", "info")
        self.recommendation_var.set("Round ended - Click 'START NEW ROUND' for next hand")
        self.update_status("Ready - Click 'START NEW ROUND' for next hand")
        
        # Reset strength meter
        self.strength_percentage_var.set("--")
        self.strength_progress['value'] = 0
        self.strength_description_var.set("Start a round to see hand strength")
        
        # Reset button states
        self.new_round_button.config(state='normal')
        self.end_round_button.config(state='disabled')
        self.analyze_button.config(state='disabled')
    
    def calculate_and_display_hand_strength(self, hole_cards):
        """Calculate and display pre-flop hand strength percentage"""
        try:
            # Log the original input for debugging
            self.log_message(f"🔍 Parsing hole cards input: '{hole_cards}'", "info")
            
            # Clean up the hole cards string - remove extra characters
            cleaned_cards = hole_cards.strip()
            # Remove common prefixes/suffixes that might be in ChatGPT responses
            cleaned_cards = cleaned_cards.replace('**', '').replace('*', '')
            cleaned_cards = cleaned_cards.replace('MY HOLE CARDS:', '').replace('HOLE CARDS:', '')
            cleaned_cards = cleaned_cards.replace('Your hole cards are', '').replace('your hole cards are', '')
            cleaned_cards = cleaned_cards.replace('The hole cards are', '').replace('the hole cards are', '')
            cleaned_cards = cleaned_cards.strip()
            
            self.log_message(f"🔍 After cleaning: '{cleaned_cards}'", "info")
            
            # Use regex to extract card patterns (rank + suit)
            import re
            # Pattern to match cards like A♠, 10♥, K♦, etc.
            card_pattern = r'(10|[AKQJ2-9])([♠♥♦♣])'
            card_matches = re.findall(card_pattern, cleaned_cards)
            
            self.log_message(f"🔍 Regex matches: {card_matches}", "info")
            
            if len(card_matches) == 2:
                # Successfully found exactly 2 cards with regex
                cards = [f"{rank}{suit}" for rank, suit in card_matches]
                card1, card2 = cards[0], cards[1]
                self.log_message(f"🔍 Regex parsing successful: {card1}, {card2}", "success")
            else:
                # Fallback to original parsing method
                # Remove common connecting words
                cleaned_cards = cleaned_cards.replace(' and ', ' ').replace(',', ' ')
                # Split and filter for card-like strings
                words = cleaned_cards.split()
                cards = []
                for word in words:
                    # Check if word looks like a card (has both rank and suit)
                    if len(word) >= 2 and any(suit in word for suit in ['♠', '♥', '♦', '♣']):
                        cards.append(word)
                
                self.log_message(f"🔍 Fallback parsing found cards: {cards}", "info")
                
                if len(cards) != 2:
                    self.log_message(f"❌ Could not parse hole cards: '{hole_cards}' -> '{cleaned_cards}' -> {cards}", "error")
                    self.log_message(f"💡 Expected format: 'A♠ K♦' or 'Your hole cards are A♠ and K♦'", "warning")
                    self.log_message(f"🔍 Words found: {words}", "warning")
                    self.strength_percentage_var.set("Error")
                    self.strength_description_var.set("Could not parse hole cards")
                    return
                
                card1, card2 = cards[0], cards[1]
                self.log_message(f"🔍 Fallback parsing successful: {card1}, {card2}", "success")
            
            # Extract ranks and suits
            rank1, suit1 = self.parse_card(card1)
            rank2, suit2 = self.parse_card(card2)
            
            self.log_message(f"🔍 Parsed ranks/suits: {card1} -> {rank1}/{suit1}, {card2} -> {rank2}/{suit2}", "info")
            
            if not rank1 or not rank2:
                self.log_message(f"❌ Could not parse card ranks: {card1} -> {rank1}, {card2} -> {rank2}", "error")
                self.strength_percentage_var.set("Error")
                self.strength_description_var.set("Could not parse card ranks")
                return
            
            # Calculate strength
            strength_percentage = self.calculate_preflop_strength(rank1, rank2, suit1 == suit2)
            
            # Update UI
            self.strength_percentage_var.set(f"{strength_percentage}%")
            self.strength_progress['value'] = strength_percentage
            
            # Set description based on strength
            if strength_percentage >= 80:
                description = "Premium hand - Very strong"
                color = "#4CAF50"  # Green
            elif strength_percentage >= 60:
                description = "Strong hand - Good to play"
                color = "#2196F3"  # Blue
            elif strength_percentage >= 40:
                description = "Playable hand - Position dependent"
                color = "#FF9800"  # Orange
            elif strength_percentage >= 20:
                description = "Weak hand - Fold in most situations"
                color = "#f44336"  # Red
            else:
                description = "Very weak hand - Almost always fold"
                color = "#9E9E9E"  # Gray
            
            self.strength_description_var.set(description)
            
            # Update progress bar color (if possible with ttk)
            style = ttk.Style()
            style.configure("Strength.Horizontal.TProgressbar", foreground=color, background=color)
            self.strength_progress.configure(style="Strength.Horizontal.TProgressbar")
            
            self.log_message(f"💪 Hand strength calculated: {card1} {card2} = {strength_percentage}%", "success")
            
        except Exception as e:
            self.log_message(f"❌ Error calculating hand strength: {str(e)}", "error")
            import traceback
            self.log_message(f"🔍 Full traceback: {traceback.format_exc()}", "error")
            self.strength_percentage_var.set("Error")
            self.strength_description_var.set("Could not calculate strength")
    
    def parse_card(self, card_str):
        """Parse a card string like 'A♠' into rank and suit"""
        try:
            if len(card_str) < 2:
                return None, None
            
            # Handle 10 specially
            if card_str.startswith('10'):
                rank = '10'
                suit = card_str[2:] if len(card_str) > 2 else None
            else:
                rank = card_str[0]
                suit = card_str[1:] if len(card_str) > 1 else None
            
            return rank, suit
        except:
            return None, None
    
    def calculate_preflop_strength(self, rank1, rank2, is_suited):
        """Calculate pre-flop hand strength percentage (0-100)"""
        try:
            # Convert ranks to numerical values for comparison
            rank_values = {'A': 14, 'K': 13, 'Q': 12, 'J': 11, '10': 10, 
                          '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2}
            
            val1 = rank_values.get(rank1, 0)
            val2 = rank_values.get(rank2, 0)
            
            if val1 == 0 or val2 == 0:
                return 0
            
            # Ensure val1 >= val2 for consistency
            if val1 < val2:
                val1, val2 = val2, val1
            
            # Pocket pairs
            if val1 == val2:
                if val1 >= 13:  # AA, KK
                    return 95
                elif val1 >= 11:  # QQ, JJ
                    return 85
                elif val1 >= 9:  # TT, 99
                    return 75
                elif val1 >= 7:  # 88, 77
                    return 65
                elif val1 >= 5:  # 66, 55
                    return 55
                else:  # 44, 33, 22
                    return 45
            
            # High card combinations
            base_strength = 0
            
            # Premium combinations
            if val1 == 14:  # Ace high
                if val2 >= 13:  # AK
                    base_strength = 80 if is_suited else 75
                elif val2 >= 11:  # AQ, AJ
                    base_strength = 70 if is_suited else 65
                elif val2 >= 9:  # AT, A9
                    base_strength = 60 if is_suited else 50
                elif val2 >= 7:  # A8, A7
                    base_strength = 50 if is_suited else 35
                elif val2 >= 5:  # A6, A5
                    base_strength = 45 if is_suited else 30
                else:  # A4, A3, A2
                    base_strength = 40 if is_suited else 25
            
            elif val1 == 13:  # King high
                if val2 >= 12:  # KQ
                    base_strength = 70 if is_suited else 65
                elif val2 >= 10:  # KJ, KT
                    base_strength = 60 if is_suited else 50
                elif val2 >= 8:  # K9, K8
                    base_strength = 50 if is_suited else 35
                else:
                    base_strength = 40 if is_suited else 25
            
            elif val1 == 12:  # Queen high
                if val2 >= 11:  # QJ
                    base_strength = 65 if is_suited else 55
                elif val2 >= 9:  # QT, Q9
                    base_strength = 55 if is_suited else 40
                else:
                    base_strength = 35 if is_suited else 20
            
            elif val1 == 11:  # Jack high
                if val2 >= 10:  # JT
                    base_strength = 60 if is_suited else 50
                elif val2 >= 8:  # J9, J8
                    base_strength = 45 if is_suited else 30
                else:
                    base_strength = 30 if is_suited else 15
            
            elif val1 == 10:  # Ten high
                if val2 >= 9:  # T9
                    base_strength = 50 if is_suited else 35
                elif val2 >= 7:  # T8, T7
                    base_strength = 40 if is_suited else 25
                else:
                    base_strength = 25 if is_suited else 10
            
            else:  # 9 high and below
                if val1 - val2 <= 1:  # Connected or one gap
                    base_strength = 35 if is_suited else 20
                elif val1 - val2 <= 3:  # Small gap
                    base_strength = 25 if is_suited else 10
                else:
                    base_strength = 15 if is_suited else 5
            
            # Bonus for suited connectors
            if is_suited and abs(val1 - val2) <= 1 and val1 >= 7:
                base_strength += 10
            
            # Ensure within bounds
            return max(0, min(100, base_strength))
            
        except Exception as e:
            print(f"Error calculating strength: {e}")
            return 0
    
    def load_settings(self):
        """Load settings from settings.json"""
        try:
            with open('settings.json', 'r') as f:
                return json.load(f)
        except FileNotFoundError:
            # Create default settings if file doesn't exist
            default_settings = {
                "theme": "dark",
                "coordinates": {
                    "full_table": {
                        "left": -1467,
                        "top": 144,
                        "right": -126,
                        "bottom": 974
                    },
                    "community_cards": {
                        "width_percentage": 30,
                        "height_percentage": 20,
                        "left": -1076,
                        "top": 366,
                        "right": -648,
                        "bottom": 567
                    }
                },
                "risk_level": "balanced",
                "username": "flippedpro",
                "api_key": "",
                "auto_save_screenshots": True,
                "sound_notifications": False,
                "analysis_timeout": 30
            }
            self.save_settings(default_settings)
            return default_settings
        except Exception as e:
            print(f"Error loading settings: {e}")
            return {}
    
    def save_settings(self, settings=None):
        """Save settings to settings.json"""
        try:
            settings_to_save = settings or self.settings
            with open('settings.json', 'w') as f:
                json.dump(settings_to_save, f, indent=4)
        except Exception as e:
            print(f"Error saving settings: {e}")
    
    def update_username(self):
        """Update the poker username setting"""
        try:
            new_username = self.username_var.get().strip()
            if not new_username:
                self.log_message("❌ Username cannot be empty", "error")
                return
            
            # Update settings
            self.settings['username'] = new_username
            self.save_settings()
            
            self.log_message(f"✅ Username updated to: '{new_username}'", "success")
            self.log_message("💡 Username will be used for hole card detection in new rounds", "info")
            
        except Exception as e:
            self.log_message(f"❌ Failed to update username: {str(e)}", "error")
    
    def update_api_key(self):
        """Allow user to update their OpenAI API key"""
        try:
            from tkinter import simpledialog, messagebox
            
            # Show current status
            current_status = "✅ Configured" if self.gpt_available else "❌ Not configured"
            
            # Prompt for new API key
            new_api_key = simpledialog.askstring(
                "Update OpenAI API Key",
                f"Current status: {current_status}\n\n"
                "Enter your new OpenAI API key:\n\n"
                "• Get your key from: https://platform.openai.com/\n"
                "• Make sure you have GPT-4 Vision access\n"
                "• Your key will be saved securely\n\n"
                "New API Key:",
                show='*'
            )
            
            if new_api_key is None:  # User cancelled
                return
            
            new_api_key = new_api_key.strip()
            
            if not new_api_key:
                messagebox.showerror("Invalid API Key", "Please enter a valid API key.")
                return
            
            if not new_api_key.startswith('sk-'):
                result = messagebox.askyesno(
                    "API Key Format",
                    "The API key doesn't start with 'sk-' which is the standard format.\n\n"
                    "Are you sure this is correct?"
                )
                if not result:
                    return
            
            # Try to initialize with the new key
            if self.initialize_gpt_analyzer(new_api_key):
                # Save the new key to settings
                self.settings['api_key'] = new_api_key
                self.save_settings()
                
                self.log_message("✅ API key updated successfully!", "success")
                self.log_message("🧠 GPT-4 Vision is now ready for analysis", "gpt")
                
                messagebox.showinfo(
                    "Success! 🎉",
                    "API key updated successfully!\n\n"
                    "PokerAI is now ready for analysis."
                )
            else:
                messagebox.showerror(
                    "API Key Error",
                    "Failed to initialize with this API key.\n\n"
                    "Please check:\n"
                    "• API key is valid\n"
                    "• You have GPT-4 Vision access\n"
                    "• Your internet connection"
                )
                
        except Exception as e:
            self.log_message(f"❌ Failed to update API key: {str(e)}", "error")
    
    def run(self):
        """Start the GUI application"""
        try:
            # Initial log messages
            self.log_message("🃏 Poker Analysis Bot Started", "success")
            self.log_message("🧠 Follow @YuhgoSlavia on X", "gpt")
            
            if self.gpt_available:
                self.log_message("✅ ChatGPT API configured and ready!", "success")
                self.log_message("💡 Click 'ANALYZE POKER HAND' to get winning recommendations", "info")
            else:
                self.log_message("⚠️ ChatGPT API not configured", "warning")
                self.log_message("🚀 Click 'SETUP CHATGPT API KEY' to get started", "info")
            
            self.root.protocol("WM_DELETE_WINDOW", self.on_closing)
            self.root.mainloop()
            
        except Exception as e:
            print(f"GUI Error: {e}")
        finally:
            self.cleanup()
    
    def on_closing(self):
        """Handle application closing"""
        self.cleanup()
        self.root.destroy()
    
    def cleanup(self):
        """Cleanup resources"""
        try:
            # Disconnect Discord RPC
            if self.discord_rpc:
                self.discord_rpc.disconnect()
        except:
            pass

    def save_coordinates(self, area_type, left, top, right, bottom):
        """Save the selected coordinates to settings and update capture methods"""
        try:
            # Update settings
            if area_type == "hole_cards":
                self.settings.setdefault('coordinates', {})['hole_cards'] = {
                    "left": left, "top": top, "right": right, "bottom": bottom
                }
            elif area_type == "community_cards":
                self.settings.setdefault('coordinates', {})['community_cards'] = {
                    "left": left, "top": top, "right": right, "bottom": bottom
                }
            
            # Save settings to file
            self.save_settings()
            
            # Update capture methods with new coordinates
            self.update_capture_coordinates()
            
        except Exception as e:
            self.log_message(f"❌ Failed to save coordinates: {str(e)}", "error")
    
    def update_capture_coordinates(self):
        """Update the screenshot capture methods with new coordinates"""
        try:
            hole_coords = self.settings.get('coordinates', {}).get('hole_cards')
            community_coords = self.settings.get('coordinates', {}).get('community_cards')
            
            if hole_coords:
                # Update hole cards capture method
                def new_hole_cards_capture(save_path=None):
                    if save_path is None:
                        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                        save_path = os.path.join(self.capture.screenshots_dir, f"hole_cards_{timestamp}.png")
                    return self.capture.capture_region(
                        hole_coords['left'], hole_coords['top'], 
                        hole_coords['right'], hole_coords['bottom'], 
                        save_path
                    )
                
                # Replace the method
                self.capture.capture_hole_cards_area = new_hole_cards_capture
                self.log_message("✅ Hole cards capture area updated", "success")
            
            if community_coords:
                # Update community cards capture method
                def new_community_cards_capture(save_path=None):
                    if save_path is None:
                        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                        save_path = os.path.join(self.capture.screenshots_dir, f"community_cards_{timestamp}.png")
                    return self.capture.capture_region(
                        community_coords['left'], community_coords['top'], 
                        community_coords['right'], community_coords['bottom'], 
                        save_path
                    )
                
                # Replace the method
                self.capture.capture_community_cards_area = new_community_cards_capture
                self.log_message("✅ Community cards capture area updated", "success")
            
        except Exception as e:
            self.log_message(f"❌ Failed to update capture coordinates: {str(e)}", "error")
    
    def setup_other_section(self, parent):
        """Setup the Other section with hyperlinks and utilities"""
        other_section = tk.Frame(parent, bg=self.colors['bg_tertiary'], relief='flat', bd=1)
        other_section.pack(fill=tk.X, padx=15, pady=(0, 8))  # Compact padding
        
        # Section header
        other_header = tk.Frame(other_section, bg=self.colors['bg_tertiary'])
        other_header.pack(fill=tk.X, padx=15, pady=(6, 4))  # Compact padding
        
        tk.Label(other_header,
                text="🔗 Other",
                font=self.fonts['subheading'],
                bg=self.colors['bg_tertiary'],
                fg=self.colors['text_primary']).pack(anchor=tk.W)
        
        # Content frame
        content_frame = tk.Frame(other_section, bg=self.colors['bg_tertiary'])
        content_frame.pack(fill=tk.X, padx=15, pady=(0, 8))  # Reduced padding
        
        # Hand strength table button (prominent)
        strength_table_btn = self.create_modern_button(
            content_frame,
            "📊 Show Hand Strength Table",
            self.show_hand_strength_table,
            style='primary'
        )
        strength_table_btn.pack(fill=tk.X, pady=(0, 6))  # Reduced spacing
        
        # Cost reset button
        cost_reset_btn = self.create_modern_button(
            content_frame,
            "💰 Reset Session Cost",
            self.reset_session_cost,
            style='secondary'
        )
        cost_reset_btn.pack(fill=tk.X, pady=(0, 6))  # Reduced spacing
        
        # Hyperlinks row
        links_frame = tk.Frame(content_frame, bg=self.colors['bg_tertiary'])
        links_frame.pack(fill=tk.X, pady=(0, 4))  # Reduced spacing
        
        # Text setup guide link
        text_guide_link = tk.Label(links_frame,
                                  text="📖 Text Setup Guide",
                                  font=self.fonts['body'],
                                  bg=self.colors['bg_tertiary'],
                                  fg=self.colors['accent_blue'],
                                  cursor='hand2')
        text_guide_link.pack(side=tk.LEFT, padx=(0, 15))  # Reduced spacing
        text_guide_link.bind("<Button-1>", lambda e: self.show_text_guide())
        
        # Video setup guide link
        video_link = tk.Label(links_frame,
                             text="🎥 Video Setup Guide",
                             font=self.fonts['body'],
                             bg=self.colors['bg_tertiary'],
                             fg=self.colors['accent_blue'],
                             cursor='hand2')
        video_link.pack(side=tk.LEFT, padx=(0, 15))  # Reduced spacing
        video_link.bind("<Button-1>", lambda e: self.open_video_guide())
        
        # More tools link
        tools_link = tk.Label(links_frame,
                             text="🛠️ More Tools",
                             font=self.fonts['body'],
                             bg=self.colors['bg_tertiary'],
                             fg=self.colors['accent_blue'],
                             cursor='hand2')
        tools_link.pack(side=tk.LEFT)
        tools_link.bind("<Button-1>", lambda e: self.open_more_tools())
        
        # Add hover effects for links
        def on_link_enter(event, link):
            link.config(fg=self.lighten_color(self.colors['accent_blue']))
        
        def on_link_leave(event, link):
            link.config(fg=self.colors['accent_blue'])
        
        text_guide_link.bind("<Enter>", lambda e: on_link_enter(e, text_guide_link))
        text_guide_link.bind("<Leave>", lambda e: on_link_leave(e, text_guide_link))
        video_link.bind("<Enter>", lambda e: on_link_enter(e, video_link))
        video_link.bind("<Leave>", lambda e: on_link_leave(e, video_link))
        tools_link.bind("<Enter>", lambda e: on_link_enter(e, tools_link))
        tools_link.bind("<Leave>", lambda e: on_link_leave(e, tools_link))
    
    def show_hand_strength_table(self):
        """Show a popup window with the hand strength table"""
        try:
            # Create popup window
            table_window = tk.Toplevel(self.root)
            table_window.title("📊 Pre-flop Hand Strength Table")
            table_window.geometry("800x600")
            table_window.configure(bg=self.colors['bg_primary'])
            table_window.transient(self.root)
            table_window.grab_set()
            
            # Center the window
            table_window.update_idletasks()
            x = (table_window.winfo_screenwidth() // 2) - (800 // 2)
            y = (table_window.winfo_screenheight() // 2) - (600 // 2)
            table_window.geometry(f"800x600+{x}+{y}")
            
            # Header
            header_frame = tk.Frame(table_window, bg=self.colors['bg_primary'])
            header_frame.pack(fill=tk.X, padx=20, pady=20)
            
            tk.Label(header_frame,
                    text="📊 Pre-flop Hand Strength Reference",
                    font=self.fonts['title'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_primary']).pack()
            
            tk.Label(header_frame,
                    text="Percentage values represent approximate hand strength",
                    font=self.fonts['body'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_secondary']).pack(pady=(5, 0))
            
            # Create scrollable text area for the table
            table_frame = tk.Frame(table_window, bg=self.colors['bg_secondary'])
            table_frame.pack(fill=tk.BOTH, expand=True, padx=20, pady=(0, 20))
            
            table_text = scrolledtext.ScrolledText(table_frame,
                                                  height=25,
                                                  bg=self.colors['bg_primary'],
                                                  fg=self.colors['text_primary'],
                                                  font=('Consolas', 11),
                                                  wrap=tk.WORD,
                                                  relief='flat',
                                                  bd=1)
            table_text.pack(fill=tk.BOTH, expand=True)
            
            # Generate hand strength table content
            table_content = self.generate_hand_strength_table()
            table_text.insert(tk.END, table_content)
            table_text.config(state=tk.DISABLED)  # Make read-only
            
            # Close button
            close_btn = self.create_modern_button(table_window,
                                                 "✅ Close",
                                                 table_window.destroy,
                                                 style='secondary')
            close_btn.pack(pady=(0, 20))
            
        except Exception as e:
            self.log_message(f"❌ Failed to show hand strength table: {str(e)}", "error")
    
    def generate_hand_strength_table(self):
        """Generate the hand strength table content"""
        content = """
🃏 POCKET PAIRS
═══════════════════════════════════════════════════════════════════════════════
AA (Pocket Aces)           95%    Premium - Always play aggressively
KK (Pocket Kings)          95%    Premium - Always play aggressively  
QQ (Pocket Queens)         85%    Very Strong - Play aggressively
JJ (Pocket Jacks)          85%    Very Strong - Play aggressively
TT (Pocket Tens)           75%    Strong - Good in most positions
99 (Pocket Nines)          75%    Strong - Good in most positions
88 (Pocket Eights)         65%    Playable - Position dependent
77 (Pocket Sevens)         65%    Playable - Position dependent
66 (Pocket Sixes)          55%    Marginal - Late position preferred
55 (Pocket Fives)          55%    Marginal - Late position preferred
44 (Pocket Fours)          45%    Weak - Fold in early position
33 (Pocket Threes)         45%    Weak - Fold in early position
22 (Pocket Twos)           45%    Weak - Fold in early position

🎯 ACE HIGH HANDS
═══════════════════════════════════════════════════════════════════════════════
AKs (Ace King Suited)      80%    Premium - Play from any position
AKo (Ace King Offsuit)     75%    Very Strong - Play from any position
AQs (Ace Queen Suited)     70%    Strong - Good from most positions
AQo (Ace Queen Offsuit)    65%    Strong - Good from most positions
AJs (Ace Jack Suited)      70%    Strong - Good from most positions
AJo (Ace Jack Offsuit)     65%    Playable - Position matters
ATs (Ace Ten Suited)       60%    Playable - Good drawing potential
ATo (Ace Ten Offsuit)      50%    Marginal - Late position preferred
A9s (Ace Nine Suited)      60%    Playable - Suited connector value
A9o (Ace Nine Offsuit)     35%    Weak - Fold in early position
A8s (Ace Eight Suited)     50%    Marginal - Drawing potential
A8o (Ace Eight Offsuit)    35%    Weak - Fold in early position
A7s (Ace Seven Suited)     45%    Marginal - Suited value only
A7o (Ace Seven Offsuit)    30%    Weak - Usually fold
A6s (Ace Six Suited)       45%    Marginal - Wheel potential
A6o (Ace Six Offsuit)      30%    Weak - Usually fold
A5s (Ace Five Suited)      40%    Marginal - Wheel draw potential
A5o (Ace Five Offsuit)     25%    Weak - Usually fold
A4s (Ace Four Suited)      40%    Marginal - Wheel draw potential
A4o (Ace Four Offsuit)     25%    Weak - Usually fold
A3s (Ace Three Suited)     40%    Marginal - Wheel draw potential
A3o (Ace Three Offsuit)    25%    Weak - Usually fold
A2s (Ace Two Suited)       40%    Marginal - Wheel draw potential
A2o (Ace Two Offsuit)      25%    Weak - Usually fold

👑 KING HIGH HANDS
═══════════════════════════════════════════════════════════════════════════════
KQs (King Queen Suited)    70%    Strong - Good from most positions
KQo (King Queen Offsuit)   65%    Strong - Good from most positions
KJs (King Jack Suited)     60%    Playable - Good drawing potential
KJo (King Jack Offsuit)    50%    Marginal - Position dependent
KTs (King Ten Suited)      60%    Playable - Good drawing potential
KTo (King Ten Offsuit)     50%    Marginal - Position dependent
K9s (King Nine Suited)     50%    Marginal - Late position only
K9o (King Nine Offsuit)    35%    Weak - Usually fold
K8s (King Eight Suited)    50%    Marginal - Late position only
K8o (King Eight Offsuit)   35%    Weak - Usually fold

♕ QUEEN HIGH HANDS
═══════════════════════════════════════════════════════════════════════════════
QJs (Queen Jack Suited)    65%    Strong - Good from most positions
QJo (Queen Jack Offsuit)   55%    Playable - Position matters
QTs (Queen Ten Suited)     55%    Playable - Good drawing potential
QTo (Queen Ten Offsuit)    40%    Marginal - Late position preferred
Q9s (Queen Nine Suited)    55%    Playable - Drawing potential
Q9o (Queen Nine Offsuit)   20%    Weak - Usually fold

🃏 JACK HIGH HANDS
═══════════════════════════════════════════════════════════════════════════════
JTs (Jack Ten Suited)      60%    Playable - Excellent drawing hand
JTo (Jack Ten Offsuit)     50%    Marginal - Position dependent
J9s (Jack Nine Suited)     45%    Marginal - Drawing potential
J9o (Jack Nine Offsuit)    30%    Weak - Late position only

🔟 SUITED CONNECTORS & OTHERS
═══════════════════════════════════════════════════════════════════════════════
T9s (Ten Nine Suited)      50%    Playable - Good drawing potential
T9o (Ten Nine Offsuit)     35%    Marginal - Late position only
98s (Nine Eight Suited)    35%    Marginal - Drawing potential
87s (Eight Seven Suited)   35%    Marginal - Drawing potential
76s (Seven Six Suited)     30%    Weak - Speculative play only
65s (Six Five Suited)      25%    Weak - Speculative play only

📋 GENERAL GUIDELINES
═══════════════════════════════════════════════════════════════════════════════
• s = Suited (same suit)    • o = Offsuit (different suits)
• Suited hands are generally 5-10% stronger than offsuit
• Position matters greatly for marginal hands (65% and below)
• Early position: Play only premium hands (75%+)
• Middle position: Add strong hands (65%+)
• Late position: Can play marginal hands (45%+)
• Adjust for table dynamics, stack sizes, and opponent tendencies

💡 STRATEGY NOTES
═══════════════════════════════════════════════════════════════════════════════
Conservative: Play hands 70%+ in early position, 60%+ in late position
Balanced: Play hands 65%+ in early position, 50%+ in late position  
Aggressive: Play hands 60%+ in early position, 40%+ in late position

Remember: These are starting hand guidelines. Post-flop play, position,
opponent tendencies, and stack sizes all significantly impact decisions!
"""
        return content
    
    def open_video_guide(self):
        """Open the video setup guide URL"""
        try:
            import webbrowser
            # You can replace this URL with your actual video guide URL
            video_url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"  # Placeholder URL
            webbrowser.open(video_url)
            self.log_message("🎥 Opening video setup guide...", "info")
        except Exception as e:
            self.log_message(f"❌ Failed to open video guide: {str(e)}", "error")
    
    def open_more_tools(self):
        """Open the more tools URL"""
        try:
            import webbrowser
            # You can replace this URL with your actual tools page URL
            tools_url = "https://github.com/YuhgoSlavia"  # Placeholder URL
            webbrowser.open(tools_url)
            self.log_message("🛠️ Opening more tools page...", "info")
        except Exception as e:
            self.log_message(f"❌ Failed to open more tools: {str(e)}", "error")
    
    def open_discord(self):
        """Open the Discord invite link"""
        try:
            import webbrowser
            discord_url = "https://discord.gg/freeware"
            webbrowser.open(discord_url)
            self.log_message("💬 Opening Discord server...", "info")
        except Exception as e:
            self.log_message(f"❌ Failed to open Discord: {str(e)}", "error")
    
    def open_x_profile(self):
        """Open the X (Twitter) profile for @YuhgoSlavia"""
        try:
            import webbrowser
            x_url = "https://x.com/YuhgoSlavia"
            webbrowser.open(x_url)
            self.log_message("🐦 Opening X profile...", "info")
        except Exception as e:
            self.log_message(f"❌ Failed to open X profile: {str(e)}", "error")
    
    def calculate_api_cost(self, prompt_tokens, completion_tokens, model="gpt-4-vision-preview"):
        """Calculate the cost of an API call based on token usage"""
        # GPT-4 Vision pricing (as of 2024)
        pricing = {
            "gpt-4-vision-preview": {
                "input": 0.01 / 1000,    # $0.01 per 1K input tokens
                "output": 0.03 / 1000    # $0.03 per 1K output tokens
            },
            "gpt-4": {
                "input": 0.03 / 1000,    # $0.03 per 1K input tokens  
                "output": 0.06 / 1000    # $0.06 per 1K output tokens
            }
        }
        
        model_pricing = pricing.get(model, pricing["gpt-4-vision-preview"])
        
        input_cost = prompt_tokens * model_pricing["input"]
        output_cost = completion_tokens * model_pricing["output"]
        total_cost = input_cost + output_cost
        
        return total_cost
    
    def update_session_cost(self, prompt_tokens=0, completion_tokens=0, model="gpt-4-vision-preview"):
        """Update the session cost display"""
        try:
            # Calculate cost for this call
            call_cost = self.calculate_api_cost(prompt_tokens, completion_tokens, model)
            
            # Update session totals
            self.session_cost += call_cost
            self.api_calls_count += 1
            
            # Update display
            self.cost_var.set(f"${self.session_cost:.3f}")
            calls_text = "1 call" if self.api_calls_count == 1 else f"{self.api_calls_count} calls"
            self.calls_var.set(calls_text)
            
            # Log the cost info
            self.log_message(f"💰 API Call Cost: ${call_cost:.4f} (Input: {prompt_tokens} tokens, Output: {completion_tokens} tokens)", "info")
            self.log_message(f"💰 Session Total: ${self.session_cost:.3f} ({self.api_calls_count} calls)", "success")
            
        except Exception as e:
            self.log_message(f"❌ Error updating cost: {str(e)}", "error")
    
    def estimate_tokens(self, text):
        """Rough estimation of tokens (approximately 4 characters per token)"""
        return len(text) // 4
    
    def reset_session_cost(self):
        """Reset the session cost counter"""
        self.session_cost = 0.0
        self.api_calls_count = 0
        self.cost_var.set("$0.00")
        self.calls_var.set("0 calls")
        self.log_message("💰 Session cost reset", "info")
    
    def show_theme_menu(self):
        """Show theme selection menu"""
        try:
            # Create theme selection window
            theme_window = tk.Toplevel(self.root)
            theme_window.title("🎨 Select Theme")
            theme_window.geometry("500x550")  # Made taller to prevent cutoff
            theme_window.configure(bg=self.colors['bg_primary'])
            theme_window.transient(self.root)
            theme_window.grab_set()
            
            # Center the window
            theme_window.update_idletasks()
            x = (theme_window.winfo_screenwidth() // 2) - (500 // 2)
            y = (theme_window.winfo_screenheight() // 2) - (550 // 2)  # Updated for new height
            theme_window.geometry(f"500x550+{x}+{y}")  # Updated geometry
            
            # Header
            header_frame = tk.Frame(theme_window, bg=self.colors['bg_primary'])
            header_frame.pack(fill=tk.X, padx=20, pady=20)
            
            tk.Label(header_frame,
                    text="🎨 Choose Your Theme",
                    font=self.fonts['title'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_secondary']).pack()
            
            tk.Label(header_frame,
                    text="Select a theme to customize the appearance",
                    font=self.fonts['body'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_muted']).pack(pady=(5, 0))
            
            # Theme buttons
            themes_frame = tk.Frame(theme_window, bg=self.colors['bg_primary'])
            themes_frame.pack(fill=tk.BOTH, expand=True, padx=20, pady=(0, 20))
            
            theme_info = {
                'modern': {'name': '🌙 Modern Dark', 'desc': 'Clean and professional'},
                'vaporwave': {'name': '💖 Vaporwave', 'desc': 'Retro neon pink aesthetic'},
                'cyberpunk': {'name': '🤖 Cyberpunk', 'desc': 'Matrix green hacker style'},
                'dark_blue': {'name': '🌊 Dark Blue', 'desc': 'Cool blue professional theme'}
            }
            
            for theme_key, info in theme_info.items():
                theme_frame = tk.Frame(themes_frame, bg=self.colors['bg_secondary'], relief='solid', bd=2)
                theme_frame.pack(fill=tk.X, pady=5)
                
                # Current theme indicator
                indicator = "● " if theme_key == self.current_theme else "○ "
                
                theme_btn = tk.Button(theme_frame,
                                     text=f"{indicator}{info['name']}",
                                     font=self.fonts['button_medium'],
                                     bg=self.colors['bg_secondary'],
                                     fg=self.colors['text_primary'],
                                     relief='flat',
                                     bd=0,
                                     pady=10,
                                     cursor='hand2',
                                     command=lambda t=theme_key: self.switch_theme(t, theme_window))
                theme_btn.pack(fill=tk.X, side=tk.TOP)
                
                desc_label = tk.Label(theme_frame,
                                     text=info['desc'],
                                     font=self.fonts['small'],
                                     bg=self.colors['bg_secondary'],
                                     fg=self.colors['text_muted'])
                desc_label.pack(pady=(0, 5))
                
                # Hover effects
                def on_enter(e, btn=theme_btn):
                    btn.config(bg=self.colors['bg_tertiary'])
                
                def on_leave(e, btn=theme_btn):
                    btn.config(bg=self.colors['bg_secondary'])
                
                theme_btn.bind("<Enter>", on_enter)
                theme_btn.bind("<Leave>", on_leave)
            
            # Close button
            close_btn = self.create_modern_button(theme_window,
                                                 "✅ Close",
                                                 theme_window.destroy,
                                                 style='secondary')
            close_btn.pack(pady=(0, 20))
            
        except Exception as e:
            self.log_message(f"❌ Failed to show theme menu: {str(e)}", "error")
    
    def switch_theme(self, theme_name, theme_window=None):
        """Switch to a different theme"""
        try:
            if theme_name in self.themes:
                self.current_theme = theme_name
                self.load_theme_colors()
                
                # Close theme window if provided
                if theme_window:
                    theme_window.destroy()
                
                # Refresh the entire UI
                self.refresh_ui()
                
                self.log_message(f"🎨 Theme switched to: {theme_name.title()}", "success")
            else:
                self.log_message(f"❌ Unknown theme: {theme_name}", "error")
                
        except Exception as e:
            self.log_message(f"❌ Failed to switch theme: {str(e)}", "error")
    
    def refresh_ui(self):
        """Refresh the UI with new theme colors"""
        try:
            # Update root background
            self.root.configure(bg=self.colors['bg_primary'])
            
            # Recreate the UI with new colors
            # Clear existing widgets
            for widget in self.root.winfo_children():
                widget.destroy()
            
            # Recreate the UI
            self.setup_ui()
            
        except Exception as e:
            self.log_message(f"❌ Failed to refresh UI: {str(e)}", "error")
    
    def check_and_setup_api_key(self):
        """Check for API key and prompt user if missing"""
        api_key = self.settings.get('api_key', '').strip()
        
        # Check if API key is missing or placeholder
        if not api_key or api_key == 'your-openai-api-key-here':
            self.prompt_for_api_key()
        else:
            self.initialize_gpt_analyzer(api_key)
    
    def prompt_for_api_key(self):
        """Prompt user to enter their OpenAI API key"""
        from tkinter import messagebox, simpledialog
        
        # Show welcome message
        messagebox.showinfo(
            "Welcome to PokerAI! 🃏",
            "Welcome to PokerAI!\n\n"
            "To get started, you'll need to enter your OpenAI API key.\n\n"
            "This key is required for GPT-4 Vision analysis and will be saved securely in your settings file.\n\n"
            "You can get an API key from: https://platform.openai.com/"
        )
        
        # Prompt for API key
        while True:
            api_key = simpledialog.askstring(
                "OpenAI API Key Required",
                "Please enter your OpenAI API key:\n\n"
                "• Get your key from: https://platform.openai.com/\n"
                "• Make sure you have GPT-4 Vision access\n"
                "• Your key will be saved securely\n\n"
                "API Key:",
                show='*'  # Hide the key as it's typed
            )
            
            if api_key is None:  # User cancelled
                messagebox.showwarning(
                    "API Key Required",
                    "PokerAI requires an OpenAI API key to function.\n\n"
                    "You can add it later in the settings or restart the application."
                )
                return
            
            api_key = api_key.strip()
            
            if not api_key:
                messagebox.showerror("Invalid API Key", "Please enter a valid API key.")
                continue
            
            if not api_key.startswith('sk-'):
                result = messagebox.askyesno(
                    "API Key Format",
                    "The API key doesn't start with 'sk-' which is the standard format.\n\n"
                    "Are you sure this is correct?"
                )
                if not result:
                    continue
            
            # Try to initialize with the provided key
            if self.initialize_gpt_analyzer(api_key):
                # Save the key to settings
                self.settings['api_key'] = api_key
                self.save_settings()
                messagebox.showinfo(
                    "Success! 🎉",
                    "API key saved successfully!\n\n"
                    "PokerAI is now ready to use."
                )
                break
            else:
                retry = messagebox.askyesno(
                    "API Key Error",
                    "Failed to initialize with this API key.\n\n"
                    "This could be due to:\n"
                    "• Invalid API key\n"
                    "• No GPT-4 Vision access\n"
                    "• Network issues\n\n"
                    "Would you like to try again?"
                )
                if not retry:
                    break
    
    def initialize_gpt_analyzer(self, api_key):
        """Initialize GPT Vision analyzer with the provided API key"""
        try:
            self.gpt_analyzer = GPTVisionAnalyzer(api_key=api_key)
            self.gpt_available = True
            print("✅ GPT Vision analyzer initialized successfully")
            return True
        except Exception as e:
            print(f"❌ Failed to initialize GPT Vision analyzer: {e}")
            self.gpt_analyzer = None
            self.gpt_available = False
            return False
    
    def show_text_guide(self):
        """Show a comprehensive text guide window"""
        try:
            # Create guide window
            guide_window = tk.Toplevel(self.root)
            guide_window.title("📖 PokerAI Complete Setup & Usage Guide")
            guide_window.geometry("900x700")
            guide_window.configure(bg=self.colors['bg_primary'])
            guide_window.transient(self.root)
            guide_window.grab_set()
            
            # Center the window
            guide_window.update_idletasks()
            x = (guide_window.winfo_screenwidth() // 2) - (900 // 2)
            y = (guide_window.winfo_screenheight() // 2) - (700 // 2)
            guide_window.geometry(f"900x700+{x}+{y}")
            
            # Header
            header_frame = tk.Frame(guide_window, bg=self.colors['bg_primary'])
            header_frame.pack(fill=tk.X, padx=20, pady=20)
            
            tk.Label(header_frame,
                    text="📖 PokerAI Complete Setup & Usage Guide",
                    font=self.fonts['title'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_primary']).pack()
            
            tk.Label(header_frame,
                    text="Everything you need to know to get started with PokerAI",
                    font=self.fonts['body'],
                    bg=self.colors['bg_primary'],
                    fg=self.colors['text_secondary']).pack(pady=(5, 0))
            
            # Create scrollable text area for the guide
            guide_frame = tk.Frame(guide_window, bg=self.colors['bg_secondary'])
            guide_frame.pack(fill=tk.BOTH, expand=True, padx=20, pady=(0, 20))
            
            guide_text = scrolledtext.ScrolledText(guide_frame,
                                                  height=30,
                                                  bg=self.colors['bg_primary'],
                                                  fg=self.colors['text_primary'],
                                                  font=('Segoe UI', 11),
                                                  wrap=tk.WORD,
                                                  relief='flat',
                                                  bd=1)
            guide_text.pack(fill=tk.BOTH, expand=True)
            
            # Generate guide content
            guide_content = self.generate_text_guide()
            guide_text.insert(tk.END, guide_content)
            guide_text.config(state=tk.DISABLED)  # Make read-only
            
            # Close button
            close_btn = self.create_modern_button(guide_window,
                                                 "✅ Close Guide",
                                                 guide_window.destroy,
                                                 style='secondary')
            close_btn.pack(pady=(0, 20))
            
        except Exception as e:
            self.log_message(f"❌ Failed to show text guide: {str(e)}", "error")
    
    def generate_text_guide(self):
        """Generate the comprehensive text guide content"""
        content = """
🃏 WELCOME TO POKERAI - YOUR AI POKER ASSISTANT
═══════════════════════════════════════════════════════════════════════════════

PokerAI is an advanced poker analysis tool that uses GPT-4 Vision to analyze your poker hands and provide strategic recommendations in real-time. This guide will walk you through everything you need to know to get started.

🚀 GETTING STARTED
═══════════════════════════════════════════════════════════════════════════════

1. FIRST-TIME SETUP
   • Launch PokerAI for the first time
   • Enter your OpenAI API key when prompted
   • Get your API key from: https://platform.openai.com/
   • Make sure you have GPT-4 Vision access enabled

2. DUAL MONITOR SETUP (RECOMMENDED)
   • Set up your poker game on a second monitor
   • Keep PokerAI running on your primary monitor
   • This ensures smooth operation without interference

3. CONFIGURE SCREEN COORDINATES
   • Click "🎯 Setup Coordinates" in Tools & Utilities
   • Set up "Hole Cards Area" (captures your entire poker table)
   • Set up "Community Cards Area" (captures just the community cards)
   • Test your coordinates to ensure they work properly

🎮 HOW TO USE POKERAI
═══════════════════════════════════════════════════════════════════════════════

STEP 1: START A NEW ROUND
• Click "🆕 START NEW ROUND" button
• PokerAI will take a screenshot and identify your hole cards
• Your username must be visible on screen for hole card detection
• Update your username in the configuration section if needed

STEP 2: ANALYZE YOUR HAND
• Once hole cards are identified, click "🎯 ANALYZE CURRENT HAND"
• PokerAI captures the community cards and analyzes the situation
• AI provides strategic recommendations based on your playing style
• Results appear in the blue recommendation box and detailed log

STEP 3: END THE ROUND
• Click "🏁 END ROUND" when the hand is complete
• This resets the system for the next hand
• Start a new round for each new hand you want to analyze

⚙️ CONFIGURATION OPTIONS
═══════════════════════════════════════════════════════════════════════════════

PLAYING STYLE
• Conservative (🛡️): Safe, tight play recommendations
• Balanced (⚖️): Standard poker strategy (recommended for beginners)
• Aggressive (🚀): Higher risk, higher reward suggestions

USERNAME SETTING
• Must match your poker table username exactly
• Used for hole card detection during "Start New Round"
• Case sensitive - ensure exact match

API KEY MANAGEMENT
• Click "🔑 Update API Key" to change your OpenAI key
• Keys are saved securely in your settings file
• Monitor API costs in the top-right corner

🛠️ TOOLS & UTILITIES
═══════════════════════════════════════════════════════════════════════════════

SETUP COORDINATES
• Essential for accurate screenshot capture
• Take screenshots of all monitors first
• Select the exact areas where your poker table appears
• Test coordinates to verify they work correctly

CLEAR LOG / CLEAR SCREENSHOTS
• Clean up analysis history and saved screenshots
• Useful for privacy and storage management

OPEN SCREENSHOTS
• View saved screenshots for debugging
• Check if coordinates are capturing correctly

💪 HAND STRENGTH REFERENCE
═══════════════════════════════════════════════════════════════════════════════

The hand strength meter shows your pre-flop hand strength:
• 80-100%: Premium hands (AA, KK, AK)
• 60-79%: Strong hands (QQ, JJ, AQ)
• 40-59%: Playable hands (position dependent)
• 20-39%: Weak hands (fold in most situations)
• 0-19%: Very weak hands (almost always fold)

Click "📊 Show Hand Strength Table" for complete reference.

💰 COST MANAGEMENT
═══════════════════════════════════════════════════════════════════════════════

• Session cost is displayed in the top-right corner
• Typical cost per analysis: $0.01-$0.03
• Monitor your usage to stay within budget
• Click "💰 Reset Session Cost" to reset counter

🎯 BEST PRACTICES
═══════════════════════════════════════════════════════════════════════════════

SETUP TIPS
1. Ensure good lighting on your poker table
2. Keep the poker window fully visible and unobstructed
3. Use consistent table themes (avoid animated backgrounds)
4. Test coordinates before playing important hands
5. Keep your username clearly visible

USAGE TIPS
1. Start with Conservative mode if you're a beginner
2. Always verify AI identified your cards correctly
3. Use analysis as a guide, not absolute truth
4. Consider table dynamics and opponent tendencies
5. Practice with play money before using in real games

TROUBLESHOOTING
1. Cards not detected? Check lighting and table visibility
2. Wrong coordinates? Reconfigure using Setup Coordinates
3. API errors? Verify key and internet connection
4. Slow performance? Close unnecessary applications

⚖️ LEGAL & ETHICAL CONSIDERATIONS
═══════════════════════════════════════════════════════════════════════════════

IMPORTANT DISCLAIMERS
• This software is for educational purposes only
• Check your poker site's terms of service before use
• Some sites prohibit external analysis tools
• Users are responsible for compliance with local laws
• Use responsibly and ethically

RECOMMENDED USE CASES
✅ Personal learning and skill development
✅ Offline practice and training sessions
✅ Educational analysis of hand histories
✅ Learning optimal poker strategy

AVOID THESE USE CASES
❌ Violation of poker site terms of service
❌ Unfair advantage in real money games
❌ Professional tournaments or serious play
❌ Any use that violates local gambling laws

🔧 TECHNICAL SUPPORT
═══════════════════════════════════════════════════════════════════════════════

COMMON ISSUES
• "API key not configured": Enter your OpenAI API key
• "Could not identify hole cards": Improve lighting/visibility
• "Screenshot failed": Check coordinates and monitor setup
• "Analysis timeout": Check internet connection

GETTING HELP
• Check the analysis log for detailed error messages
• Verify all setup steps have been completed correctly
• Test individual components (coordinates, API key) separately
• Contact support if issues persist

🎨 CUSTOMIZATION
═══════════════════════════════════════════════════════════════════════════════

THEMES
• Modern Dark: Clean professional appearance
• Vaporwave: Retro neon pink aesthetic
• Cyberpunk: Matrix green hacker style
• Dark Blue: Cool blue professional theme

Change themes by clicking "🎨 Theme" in the top-right corner.

📊 UNDERSTANDING RESULTS
═══════════════════════════════════════════════════════════════════════════════

BLUE RECOMMENDATION BOX
Shows the primary action recommendation:
• FOLD: Don't invest more chips
• CALL: Match the current bet
• RAISE [amount]: Increase the bet
• CHECK: No bet required, see next card

DETAILED ANALYSIS LOG
Provides comprehensive breakdown:
• Hole cards identification
• Community cards analysis
• Strategic reasoning
• Risk assessment
• Alternative considerations

TIMING INFORMATION
• Screenshot capture time
• AI analysis duration
• Total response time
• API cost for the analysis

🎓 IMPROVING YOUR GAME
═══════════════════════════════════════════════════════════════════════════════

LEARNING FROM AI ANALYSIS
1. Compare AI recommendations with your instincts
2. Read the reasoning behind each suggestion
3. Note patterns in different playing styles
4. Practice implementing suggested strategies

BUILDING POKER SKILLS
1. Start with hand strength fundamentals
2. Learn position-based strategy
3. Understand pot odds and equity
4. Practice reading opponents
5. Develop emotional control

STUDY RESOURCES
• Hand strength table (built-in reference)
• Online poker training sites
• Poker strategy books and videos
• Practice with play money games

📈 ADVANCED FEATURES
═══════════════════════════════════════════════════════════════════════════════

ROUND-BASED ANALYSIS
• Saves your hole cards for the entire hand
• Faster community card analysis
• Consistent recommendations throughout the hand
• Tracks hand progression

COORDINATE SYSTEM
• Precise screen region capture
• Multi-monitor support
• Customizable capture areas
• Visual coordinate selection

COST TRACKING
• Real-time API usage monitoring
• Session cost accumulation
• Per-analysis cost breakdown
• Budget management tools

Remember: PokerAI is a tool to help you learn and improve. Always use your own judgment and play responsibly!

Happy playing! 🃏✨
"""
        return content

    def init_discord_rpc(self):
        """Initialize Discord Rich Presence"""
        if not self.discord_enabled:
            return
        
        try:
            self.discord_rpc = DiscordRPC("1378963654086758552")
            
            # Try to connect in a separate thread to avoid blocking the GUI
            def connect_discord():
                try:
                    if self.discord_rpc.connect():
                        self.log_message("🎮 Discord Rich Presence connected", "success")
                        # Update to idle status
                        self.discord_rpc.update_idle_status()
                    else:
                        self.log_message("⚠️ Discord Rich Presence failed to connect", "warning")
                except Exception as e:
                    self.log_message(f"⚠️ Discord RPC error: {e}", "warning")
            
            # Start connection in background
            threading.Thread(target=connect_discord, daemon=True).start()
            
        except Exception as e:
            self.log_message(f"⚠️ Discord RPC initialization failed: {e}", "warning")
            self.discord_rpc = None

    def update_discord_status(self, status_type="idle", **kwargs):
        """Update Discord Rich Presence status"""
        if not self.discord_rpc or not self.discord_enabled:
            return
        
        try:
            if status_type == "analyzing":
                hand_type = kwargs.get("hand_type", "Unknown")
                risk_level = kwargs.get("risk_level", "balanced")
                self.discord_rpc.update_analyzing_status(hand_type, risk_level)
                
            elif status_type == "round":
                hole_cards = kwargs.get("hole_cards")
                action = kwargs.get("action", "Waiting")
                self.discord_rpc.update_round_status(hole_cards, action)
                
            elif status_type == "idle":
                self.discord_rpc.update_idle_status()
                
            elif status_type == "custom":
                details = kwargs.get("details", "Analyzing poker hands")
                state = kwargs.get("state", "Cheating in Poker")
                self.discord_rpc.set_custom_status(details, state)
                
        except Exception as e:
            # Don't spam errors for Discord issues
            pass

    def toggle_discord_rpc(self):
        """Toggle Discord Rich Presence on/off"""
        self.discord_enabled = not self.discord_enabled
        
        if self.discord_enabled:
            self.init_discord_rpc()
            self.log_message("🎮 Discord Rich Presence enabled", "success")
            if hasattr(self, 'discord_toggle_btn'):
                self.discord_toggle_btn.config(text="🎮 Discord: ON")
        else:
            if self.discord_rpc:
                self.discord_rpc.disconnect()
                self.discord_rpc = None
            self.log_message("🎮 Discord Rich Presence disabled", "info")
            if hasattr(self, 'discord_toggle_btn'):
                self.discord_toggle_btn.config(text="🎮 Discord: OFF")

if __name__ == "__main__":
    app = PokerBotGUI()
    app.run() 