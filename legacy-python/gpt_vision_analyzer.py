#!/usr/bin/env python3
"""
GPT-4 Vision API Poker Analyzer
Advanced poker strategy analysis using OpenAI's Vision API
"""

import openai
import base64
import os
import time
from typing import Dict, Optional
from PIL import Image
from io import BytesIO

class GPTVisionAnalyzer:
    def __init__(self, api_key: Optional[str] = None):
        """Initialize the GPT Vision analyzer"""
        self.api_key = api_key or os.getenv('OPENAI_API_KEY')
        if not self.api_key:
            raise ValueError("OpenAI API key is required. Set OPENAI_API_KEY environment variable or pass api_key parameter.")
        
        # Initialize OpenAI client
        self.client = openai.OpenAI(api_key=self.api_key)
        
    def optimize_image(self, image_path: str) -> str:
        """Optimize image for faster API calls"""
        try:
            # Open and resize image for speed
            with Image.open(image_path) as img:
                # Convert to RGB if needed
                if img.mode != 'RGB':
                    img = img.convert('RGB')
                
                # Resize to max 1280px width while maintaining aspect ratio (increased from 1024)
                max_width = 1280
                if img.width > max_width:
                    ratio = max_width / img.width
                    new_height = int(img.height * ratio)
                    img = img.resize((max_width, new_height), Image.Resampling.LANCZOS)
                
                # Save as JPEG with higher quality for better card recognition (increased from 85 to 92)
                buffer = BytesIO()
                img.save(buffer, format='JPEG', quality=92, optimize=True)
                buffer.seek(0)
                
                # Encode to base64
                return base64.b64encode(buffer.getvalue()).decode('utf-8')
                
        except Exception as e:
            # Fallback to original method if optimization fails
            print(f"Image optimization failed, using original: {e}")
            return self.encode_image(image_path)
    
    def encode_image(self, image_path: str) -> str:
        """Encode image to base64 for API (fallback method)"""
        try:
            with open(image_path, "rb") as image_file:
                return base64.b64encode(image_file.read()).decode('utf-8')
        except Exception as e:
            raise Exception(f"Failed to encode image: {str(e)}")
    
    def analyze_poker_screenshot(self, image_path: str, risk_level: str = "balanced") -> Dict:
        """Analyze poker screenshot using GPT-4 Vision with different risk levels"""
        start_time = time.time()
        
        try:
            # Optimize image for faster upload
            print(f"🔧 Optimizing image for speed...")
            base64_image = self.optimize_image(image_path)
            
            # Different prompts based on risk level (shortened for speed)
            prompts = {
                "conservative": """
                STEP 1: Carefully examine this poker table screenshot and identify ALL visible cards:
                - My hole cards (bottom of screen): [identify the 2 cards I'm holding - rank and suit]
                - Community cards (center of table): [look for flop/turn/river cards in the middle - list each card with rank and suit, or say "none visible" if pre-flop]
                
                STEP 2: DOUBLE-CHECK your card identification (be extra careful with similar cards like 6/9, J/7, etc.):
                - Verify each card rank and suit again
                - List any cards you're uncertain about
                
                STEP 3: CONSERVATIVE poker analysis based on what you actually see.

                **CARDS SEEN:** [list all cards you identified clearly - double-checked]
                **ACTION:** [FOLD/CALL/RAISE] 
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - focus on safety, be specific about actual hand strength]
                """,
                
                "balanced": """
                STEP 1: Carefully examine this poker table screenshot and identify ALL visible cards:
                - My hole cards (bottom of screen): [identify the 2 cards I'm holding - rank and suit]
                - Community cards (center of table): [look for flop/turn/river cards in the middle - list each card with rank and suit, or say "none visible" if pre-flop]
                
                STEP 2: DOUBLE-CHECK your card identification (be extra careful with similar cards like 6/9, J/7, etc.):
                - Verify each card rank and suit again
                - List any cards you're uncertain about
                
                STEP 3: Standard poker analysis based on what you actually see.

                **CARDS SEEN:** [list all cards you identified clearly - double-checked]
                **ACTION:** [FOLD/CALL/RAISE] 
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - be specific about actual hand strength]
                """,
                
                "aggressive": """
                STEP 1: Carefully examine this poker table screenshot and identify ALL visible cards:
                - My hole cards (bottom of screen): [identify the 2 cards I'm holding - rank and suit]
                - Community cards (center of table): [look for flop/turn/river cards in the middle - list each card with rank and suit, or say "none visible" if pre-flop]
                
                STEP 2: DOUBLE-CHECK your card identification (be extra careful with similar cards like 6/9, J/7, etc.):
                - Verify each card rank and suit again
                - List any cards you're uncertain about
                
                STEP 3: higher risk poker analysis based on what you actually see.

                **CARDS SEEN:** [list all cards you identified clearly - double-checked]
                **ACTION:** [FOLD/CALL/RAISE] 
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - focus on slight higher risk, be specific about actual hand strength]
                """
            }
            
            # Select the appropriate prompt
            prompt = prompts.get(risk_level, prompts["balanced"])
            
            print(f"🧠 Sending to ChatGPT...")
            api_start = time.time()
            
            response = self.client.chat.completions.create(
                model="gpt-4o",  # Fastest GPT-4 Vision model
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/jpeg;base64,{base64_image}"
                                }
                            }
                        ]
                    }
                ],
                max_tokens=120,  # Reduced back to 120 since we simplified the prompts
                temperature=0.1  # Lower for more careful/accurate responses
            )
            
            api_time = time.time() - api_start
            print(f"⚡ API call completed in {api_time:.1f}s")
            
            analysis = response.choices[0].message.content
            
            # Parse the response into structured data
            parsed_result = self.parse_gpt_response(analysis)
            parsed_result["full_analysis"] = analysis
            parsed_result["success"] = True
            
            # Add token usage information if available
            if hasattr(response, 'usage') and response.usage:
                parsed_result["usage"] = {
                    "prompt_tokens": response.usage.prompt_tokens,
                    "completion_tokens": response.usage.completion_tokens,
                    "total_tokens": response.usage.total_tokens
                }
            
            total_time = time.time() - start_time
            print(f"🏁 Total analysis time: {total_time:.1f}s")
            
            return parsed_result
            
        except Exception as e:
            return {
                "success": False,
                "error": f"GPT Vision analysis failed: {str(e)}",
                "recommendation": "ERROR - Could not analyze with GPT Vision"
            }
    
    def parse_gpt_response(self, analysis: str) -> Dict:
        """Parse GPT response into structured data"""
        result = {
            "pot_amount": 0.0,
            "community_cards": [],
            "position": "unknown",
            "stack_info": "unknown",
            "available_actions": [],
            "recommendation": "CHECK - GPT analysis available in full_analysis"
        }
        
        try:
            lines = analysis.split('\n')
            for line in lines:
                line = line.strip()
                
                if line.startswith('**POT:**'):
                    # Extract pot amount
                    pot_text = line.replace('**POT:**', '').strip()
                    import re
                    numbers = re.findall(r'[\d,]+\.?\d*', pot_text)
                    if numbers:
                        result["pot_amount"] = float(numbers[0].replace(',', ''))
                
                elif line.startswith('**BOARD:**'):
                    # Extract board cards
                    board_text = line.replace('**BOARD:**', '').strip()
                    # Simple parsing - could be improved
                    if 'none' not in board_text.lower() and board_text != '[]':
                        result["community_cards"] = [board_text]
                
                elif line.startswith('**POSITION:**'):
                    result["position"] = line.replace('**POSITION:**', '').strip()
                
                elif line.startswith('**STACKS:**'):
                    result["stack_info"] = line.replace('**STACKS:**', '').strip()
                
                elif line.startswith('**ACTIONS:**'):
                    actions_text = line.replace('**ACTIONS:**', '').strip()
                    # Simple parsing
                    for action in ['fold', 'call', 'raise', 'bet', 'check']:
                        if action.lower() in actions_text.lower():
                            result["available_actions"].append(action.title())
                
                elif line.startswith('**RECOMMENDATION:**'):
                    result["recommendation"] = line.replace('**RECOMMENDATION:**', '').strip()
        
        except Exception as e:
            print(f"Error parsing GPT response: {e}")
        
        return result
    
    def quick_analysis(self, image_path: str, custom_question: str = None) -> str:
        """Quick poker analysis with custom question"""
        try:
            base64_image = self.encode_image(image_path)
            
            question = custom_question or "What should I do in this poker hand? Give me a quick recommendation with reasoning."
            
            response = self.client.chat.completions.create(
                model="gpt-4o",
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": question},
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/png;base64,{base64_image}"
                                }
                            }
                        ]
                    }
                ],
                max_tokens=200,
                temperature=0.3
            )
            
            return response.choices[0].message.content
            
        except Exception as e:
            return f"Quick analysis failed: {str(e)}"
    
    def analyze_hole_cards_only(self, image_path: str, username: str = "flippedpro") -> Dict:
        """Analyze screenshot to identify only the hole cards for a specific username"""
        start_time = time.time()
        
        try:
            # Optimize image for faster upload
            print(f"🔧 Optimizing image for hole card identification...")
            base64_image = self.optimize_image(image_path)
            
            # Specialized prompt for hole card identification only
            prompt = f"""
            This is a poker table screenshot. I need you to identify my 2 hole cards.

            Look for the username "{username}" in the image - this is my player name.
            
            My 2 hole cards will be located DIRECTLY ABOVE the "{username}" username.
            
            Steps:
            1. Find the text "{username}" in the image
            2. Look directly above that username for 2 playing cards
            3. Identify both cards with their rank and suit
            
            The cards should be face-up and clearly visible above my username "{username}".
            They are NOT the community cards in the center of the table.

            Please identify each card with its rank (A, K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2) and suit (♠, ♥, ♦, ♣).

            **MY HOLE CARDS:** [Card1 Card2, like "A♠ K♦"]

            If you cannot find "{username}" or cards above it, describe what you see in that area.
            """
            
            print(f"🃏 Identifying hole cards...")
            api_start = time.time()
            
            response = self.client.chat.completions.create(
                model="gpt-4o",
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/jpeg;base64,{base64_image}"
                                }
                            }
                        ]
                    }
                ],
                max_tokens=50,  # Very short since we only need 2 cards
                temperature=0.1  # Low for accuracy
            )
            
            api_time = time.time() - api_start
            print(f"⚡ Hole card identification completed in {api_time:.1f}s")
            
            analysis = response.choices[0].message.content
            
            # Parse hole cards from response
            hole_cards = self.parse_hole_cards(analysis)
            
            total_time = time.time() - start_time
            
            result = {
                "success": True,
                "hole_cards": hole_cards,
                "full_analysis": analysis,
                "timing": {"total": total_time, "gpt_analysis": api_time}
            }
            
            # Add token usage information if available
            if hasattr(response, 'usage') and response.usage:
                result["usage"] = {
                    "prompt_tokens": response.usage.prompt_tokens,
                    "completion_tokens": response.usage.completion_tokens,
                    "total_tokens": response.usage.total_tokens
                }
            
            return result
            
        except Exception as e:
            return {
                "success": False,
                "error": f"Hole card identification failed: {str(e)}",
                "hole_cards": None
            }
    
    def parse_hole_cards(self, analysis: str) -> str:
        """Parse hole cards from GPT response"""
        try:
            print(f"🔍 GPT Response for hole cards: '{analysis}'")
            
            # Use regex to extract card patterns first (most reliable)
            import re
            # Pattern to match cards like A♠, 10♥, K♦, etc.
            card_pattern = r'(10|[AKQJ2-9])([♠♥♦♣])'
            card_matches = re.findall(card_pattern, analysis)
            
            print(f"🔍 Regex found {len(card_matches)} card matches: {card_matches}")
            
            if len(card_matches) == 2:
                # Successfully found exactly 2 cards with regex
                cards = [f"{rank}{suit}" for rank, suit in card_matches]
                result = f"{cards[0]} {cards[1]}"
                print(f"🔍 Regex parsing successful: {result}")
                return result
            
            # Look for structured lines with colons
            for line in analysis.split('\n'):
                line = line.strip()
                if 'MY HOLE CARDS:' in line or 'HOLE CARDS:' in line:
                    # Extract everything after the colon
                    cards_text = line.split(':', 1)[1].strip()
                    # Remove any brackets or extra formatting
                    cards_text = cards_text.replace('[', '').replace(']', '').strip()
                    print(f"🔍 Found structured line: '{line}' -> '{cards_text}'")
                    return cards_text
            
            # Look for natural language patterns
            analysis_lower = analysis.lower()
            if 'hole cards are' in analysis_lower:
                # Find the part after "hole cards are"
                start_idx = analysis_lower.find('hole cards are') + len('hole cards are')
                remaining_text = analysis[start_idx:].strip()
                print(f"🔍 Found 'hole cards are' pattern, remaining text: '{remaining_text}'")
                
                # Extract cards from this text using regex
                card_matches = re.findall(card_pattern, remaining_text)
                if len(card_matches) >= 2:
                    cards = [f"{rank}{suit}" for rank, suit in card_matches[:2]]
                    result = f"{cards[0]} {cards[1]}"
                    print(f"🔍 Natural language parsing successful: {result}")
                    return result
            
            # Look for "Your hole cards:" pattern
            if 'your hole cards:' in analysis_lower:
                start_idx = analysis_lower.find('your hole cards:') + len('your hole cards:')
                remaining_text = analysis[start_idx:].strip()
                print(f"🔍 Found 'your hole cards:' pattern, remaining text: '{remaining_text}'")
                
                # Extract cards from this text using regex
                card_matches = re.findall(card_pattern, remaining_text)
                if len(card_matches) >= 2:
                    cards = [f"{rank}{suit}" for rank, suit in card_matches[:2]]
                    result = f"{cards[0]} {cards[1]}"
                    print(f"🔍 'Your hole cards:' parsing successful: {result}")
                    return result
            
            # If we found some cards but not exactly 2, still try to return them
            if len(card_matches) > 0:
                cards = [f"{rank}{suit}" for rank, suit in card_matches]
                if len(cards) == 1:
                    result = f"{cards[0]} UNKNOWN"
                    print(f"🔍 Partial parsing (1 card): {result}")
                    return result
                else:
                    result = " ".join(cards[:2])
                    print(f"🔍 Partial parsing (multiple cards): {result}")
                    return result
            
            # Fallback: return the whole analysis if we can't parse it
            print(f"🔍 No parsing method worked, returning full analysis")
            return analysis.strip()
            
        except Exception as e:
            print(f"Error parsing hole cards: {e}")
            return "PARSING_ERROR"
    
    def analyze_with_saved_hole_cards(self, image_path: str, saved_hole_cards: str, risk_level: str = "balanced") -> Dict:
        """Analyze community cards using previously identified hole cards"""
        start_time = time.time()
        
        try:
            # Optimize image for faster upload
            print(f"🔧 Optimizing community card image...")
            base64_image = self.optimize_image(image_path)
            
            # Different prompts based on risk level
            prompts = {
                "conservative": f"""
                I'm playing poker with hole cards: {saved_hole_cards}
                
                Look at this poker table screenshot and identify the community cards in the center of the table.
                
                Focus on the cards in the middle of the table (flop/turn/river). Identify each card clearly with rank and suit.
                
                **COMMUNITY CARDS:** [list each community card you see, like "A♠ K♦ Q♣" or say "none visible" if pre-flop]
                
                Then give CONSERVATIVE poker analysis:
                **MY HOLE CARDS:** {saved_hole_cards}
                **COMMUNITY CARDS:** [repeat the community cards you found]
                **ACTION:** [FOLD/CALL/RAISE]
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - focus on safety and hand strength]
                """,
                
                "balanced": f"""
                I'm playing poker with hole cards: {saved_hole_cards}
                
                Look at this poker table screenshot and identify the community cards in the center of the table.
                
                Focus on the cards in the middle of the table (flop/turn/river). Identify each card clearly with rank and suit.
                
                **COMMUNITY CARDS:** [list each community card you see, like "A♠ K♦ Q♣" or say "none visible" if pre-flop]
                
                Then give standard poker analysis:
                **MY HOLE CARDS:** {saved_hole_cards}
                **COMMUNITY CARDS:** [repeat the community cards you found]
                **ACTION:** [FOLD/CALL/RAISE]
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - be specific about hand strength]
                """,
                
                "aggressive": f"""
                I'm playing poker with hole cards: {saved_hole_cards}
                
                Look at this poker table screenshot and identify the community cards in the center of the table.
                
                Focus on the cards in the middle of the table (flop/turn/river). Identify each card clearly with rank and suit.
                
                **COMMUNITY CARDS:** [list each community card you see, like "A♠ K♦ Q♣" or say "none visible" if pre-flop]
                
                Then give AGGRESSIVE poker analysis:
                **MY HOLE CARDS:** {saved_hole_cards}
                **COMMUNITY CARDS:** [repeat the community cards you found]
                **ACTION:** [FOLD/CALL/RAISE]
                **AMOUNT:** [if raising, amount]
                **REASON:** [1 sentence - focus on aggression and hand strength]
                """
            }
            
            prompt = prompts.get(risk_level, prompts["balanced"])
            
            print(f"🧠 Analyzing community cards with saved hole cards...")
            api_start = time.time()
            
            response = self.client.chat.completions.create(
                model="gpt-4o",
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/jpeg;base64,{base64_image}"
                                }
                            }
                        ]
                    }
                ],
                max_tokens=150,  # Increased from 120 to accommodate verification steps
                temperature=0.1
            )
            
            api_time = time.time() - api_start
            print(f"⚡ Community card analysis completed in {api_time:.1f}s")
            
            analysis = response.choices[0].message.content
            
            # Parse the response
            parsed_result = self.parse_gpt_response(analysis)
            parsed_result["full_analysis"] = analysis
            parsed_result["success"] = True
            parsed_result["saved_hole_cards"] = saved_hole_cards
            
            # Add token usage information if available
            if hasattr(response, 'usage') and response.usage:
                parsed_result["usage"] = {
                    "prompt_tokens": response.usage.prompt_tokens,
                    "completion_tokens": response.usage.completion_tokens,
                    "total_tokens": response.usage.total_tokens
                }
            
            total_time = time.time() - start_time
            parsed_result["timing"] = {
                "gpt_analysis": api_time,
                "total": total_time
            }
            
            return parsed_result
            
        except Exception as e:
            return {
                "success": False,
                "error": f"Community card analysis failed: {str(e)}",
                "recommendation": "ERROR - Could not analyze community cards"
            }

# Test function
def test_gpt_vision():
    """Test the GPT Vision analyzer"""
    try:
        # You'll need to set your API key
        analyzer = GPTVisionAnalyzer()
        
        # Test with a screenshot
        result = analyzer.analyze_poker_screenshot("screenshots/poker_screenshot_latest.png")
        
        if result["success"]:
            print("🎯 GPT Vision Analysis:")
            print(f"Pot: ${result['pot_amount']:.2f}")
            print(f"Position: {result['position']}")
            print(f"Actions: {result['available_actions']}")
            print(f"Recommendation: {result['recommendation']}")
            print(f"\nFull Analysis:\n{result['full_analysis']}")
        else:
            print(f"❌ Analysis failed: {result['error']}")
            
    except Exception as e:
        print(f"Test failed: {e}")

if __name__ == "__main__":
    test_gpt_vision() 