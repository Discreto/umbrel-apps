/**
 * The roleplays that come with the app. Texts are English and made for this app; the web app shows them in
 * Portuguese through its dictionary, and the AI gets the English. `ai` is only for the AI.
 */
export interface Scenario { id: string; group: string; title: string; /** what is going on, to the learner */ situation: string; /** who the AI plays */ ai: string; /** three things to get done */ goals: [string, string, string] }

export const SCENARIO_GROUPS = ["Everyday", "Eating out", "Getting around", "Health", "Work and official"] as const;

export const SCENARIOS: readonly Scenario[] = [
  { id: "neighbour", group: "Everyday", title: "Meeting a neighbour", situation: "You have just moved in and meet your neighbour in the stairwell.", ai: "a friendly neighbour who has lived in the building for years",
    goals: ["Introduce yourself", "Say where you are from", "Ask something about the neighbourhood"] },
  { id: "supermarket", group: "Everyday", title: "At the supermarket", situation: "You can't find something and ask a member of staff.", ai: "a helpful supermarket employee stacking shelves",
    goals: ["Say what you are looking for", "Ask where it is", "Ask about the price or an offer"] },
  { id: "clothes", group: "Everyday", title: "Buying clothes", situation: "You want to try on a jacket, but the size isn't right.", ai: "a shop assistant in a clothes shop",
    goals: ["Say what you want", "Ask for another size or colour", "Decide and pay"] },
  { id: "return", group: "Everyday", title: "Returning something", situation: "You bought headphones that don't work and take them back to the shop.", ai: "the person at the customer service desk, polite but careful about the rules",
    goals: ["Explain what is wrong", "Say when you bought it", "Ask for your money back or a new one"] },
  { id: "birthday", group: "Everyday", title: "At a birthday party", situation: "You are at a colleague's birthday and know nobody else there.", ai: "another guest at the party, curious and chatty",
    goals: ["Say how you know the host", "Talk about your hobbies", "Ask the other guest two questions"] },
  { id: "cafe", group: "Eating out", title: "At a café", situation: "You sit down at a café and the waiter comes to your table.", ai: "a waiter in a busy café",
    goals: ["Order a drink", "Order something to eat", "Ask for the bill"] },
  { id: "restaurant", group: "Eating out", title: "Booking a table", situation: "You ring a restaurant to book a table for Saturday evening.", ai: "the person answering the phone at a popular restaurant",
    goals: ["Say for how many people and when", "Mention an allergy or a wish", "Leave your name and number"] },
  { id: "bakery", group: "Eating out", title: "At the bakery", situation: "It is your turn at the counter on a Saturday morning.", ai: "a cheerful baker behind the counter",
    goals: ["Ask for bread the way you like it", "Ask what something is", "Pay"] },
  { id: "directions", group: "Getting around", title: "Asking the way", situation: "You are lost and stop someone in the street.", ai: "a passer-by who knows the town well",
    goals: ["Ask politely for help", "Ask how to get there", "Check that you understood"] },
  { id: "train", group: "Getting around", title: "At the station", situation: "Your train is cancelled and you go to the information desk.", ai: "an employee at the station's information desk",
    goals: ["Say where you need to go", "Ask for the next connection", "Ask which platform it leaves from"] },
  { id: "hotel", group: "Getting around", title: "Checking in at a hotel", situation: "You arrive at your hotel late in the evening.", ai: "the receptionist of a small hotel",
    goals: ["Give your name and booking", "Ask about breakfast", "Ask for something for your room"] },
  { id: "airport", group: "Getting around", title: "At the airport", situation: "You are at the check-in desk with a suitcase that is a little too heavy.", ai: "a check-in agent at the airport",
    goals: ["Say where you are flying to", "Solve the problem with your suitcase", "Ask about your seat or gate"] },
  { id: "doctor", group: "Health", title: "At the doctor's", situation: "You have had a sore throat for a week and see your doctor.", ai: "a calm family doctor (give no real medical advice, only play the conversation)",
    goals: ["Describe your symptoms", "Say how long you have had them", "Ask what you should do"] },
  { id: "pharmacy", group: "Health", title: "At the pharmacy", situation: "You pick up a medicine and have a question about it.", ai: "a pharmacist (give no real medical advice, only play the conversation)",
    goals: ["Say what you came for", "Ask how to take it", "Ask about side effects"] },
  { id: "interview", group: "Work and official", title: "A job interview", situation: "You are invited to an interview for a job you would like.", ai: "a friendly manager who interviews the learner for a job; first ask which job it is",
    goals: ["Introduce yourself", "Talk about your experience", "Ask a question about the job"] },
  { id: "colleagues", group: "Work and official", title: "Lunch with colleagues", situation: "It is Monday and you have lunch with a colleague.", ai: "a colleague at the lunch table",
    goals: ["Tell what you did at the weekend", "Ask about your colleague's weekend", "Make a plan together"] },
  { id: "townhall", group: "Work and official", title: "At the town hall", situation: "You have moved and register your new address.", ai: "a civil servant at the town hall counter",
    goals: ["Explain why you are there", "Give your new address and moving date", "Ask which documents you need"] },
  { id: "landlord", group: "Work and official", title: "Ringing the landlord", situation: "The heating in your flat is broken and you ring the landlord.", ai: "a landlord who is busy but reasonable",
    goals: ["Explain the problem", "Say how urgent it is", "Agree on a day for the repair"] },
];
export const scenarioOf = (id: string) => SCENARIOS.find((s) => s.id === id);
